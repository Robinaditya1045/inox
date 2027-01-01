package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/auth"
	"github.com/inox/inox/backend/internal/database/testdb"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game"
	"github.com/inox/inox/backend/internal/game/poker"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

// These tests run the real programs against a real Postgres and Redis, and play over real
// sockets. They are skipped without TEST_DATABASE_URL and TEST_REDIS_URL.

var bin string // where the programs were built

func TestMain(m *testing.M) {
	code := 1
	defer func() { os.Exit(code) }()
	if os.Getenv("TEST_DATABASE_URL") != "" && os.Getenv("TEST_REDIS_URL") != "" {
		dir, err := os.MkdirTemp("", "inox-games")
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return
		}
		defer os.RemoveAll(dir)
		if out, err := exec.Command("go", "build", "-o", dir, ".", "../server").CombinedOutput(); err != nil {
			fmt.Fprintf(os.Stderr, "%s\n%v\n", out, err)
			return
		}
		bin = dir
	}
	code = m.Run()
}

// inox is both programs with a database of their own.
type inox struct {
	t        *testing.T
	db       *pgxpool.Pool
	redis    *redis.Client
	redisURL *url.URL
	env      []string

	games, server *program
}

// startInox starts both programs. Each test names a Redis database of its own, since a
// games program opens every table it finds in one.
func startInox(t *testing.T, redisDB int) *inox {
	t.Helper()
	if bin == "" {
		t.Skip("TEST_DATABASE_URL and TEST_REDIS_URL are not both set")
	}
	x := &inox{t: t, db: testdb.New(t)}
	at, err := url.Parse(os.Getenv("TEST_REDIS_URL"))
	if err != nil {
		t.Fatal(err)
	}
	at.Path = fmt.Sprint("/", redisDB)
	x.redisURL = at
	opts, err := redis.ParseURL(at.String())
	if err != nil {
		t.Fatal(err)
	}
	x.redis = redis.NewClient(opts)
	t.Cleanup(func() { _ = x.redis.Close() })
	if err := x.redis.Del(t.Context(), "inox:game:tables").Err(); err != nil { // of a run that was cut short
		t.Fatal(err)
	}
	db, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	q := db.Query()
	q.Set("search_path", x.db.Config().ConnConfig.RuntimeParams["search_path"])
	db.RawQuery = q.Encode()
	x.env = []string{
		"PATH=" + os.Getenv("PATH"), "HOME=" + os.Getenv("HOME"), "LOG_LEVEL=info",
		"DATABASE_URL=" + db.String(), "REDIS_URL=" + at.String(),
		"SESSION_SECRET=only-for-tests-" + uuid.NewString(),
		"GAMES_ACCESS=on", "LIVE_BROWSER_PATH=off", "MINIO_ENDPOINT=127.0.0.1:1",
	}
	x.games = x.program("games", "GAMES_HTTP_PORT", "/healthz")
	x.server = x.program("server", "HTTP_PORT", "/healthz")
	x.games.start()
	x.server.start()
	x.games.ready()
	x.server.ready()
	return x
}

type program struct {
	x                  *inox
	name, port, health string
	addr               string
	wrap               []string // a command to run it with
	env                []string // settings of its own
	cmd                *exec.Cmd
	log                string
}

func (x *inox) program(name, portVar, health string) *program {
	x.t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		x.t.Fatal(err)
	}
	defer l.Close()
	_, port, _ := net.SplitHostPort(l.Addr().String())
	p := &program{x: x, name: name, port: portVar + "=" + port, health: health, addr: "127.0.0.1:" + port}
	p.log = filepath.Join(x.t.TempDir(), name+".log")
	x.t.Cleanup(func() {
		p.stop(syscall.SIGTERM)
		if b, err := os.ReadFile(p.log); err == nil && x.t.Failed() {
			lines := strings.Split(string(b), "\n")
			x.t.Logf("the last of %s:\n%s", name, strings.Join(lines[max(0, len(lines)-25):], "\n"))
		}
	})
	return p
}

func (p *program) start() {
	p.x.t.Helper()
	log, err := os.OpenFile(p.log, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		p.x.t.Fatal(err)
	}
	defer log.Close()
	args := append(slices.Clone(p.wrap), filepath.Join(bin, p.name))
	p.cmd = exec.Command(args[0], args[1:]...)
	p.cmd.Dir = filepath.Dir(p.log) // away from any .env
	p.cmd.Env = append(append(slices.Clone(p.x.env), p.port), p.env...)
	p.cmd.Stdout, p.cmd.Stderr = log, log
	if err := p.cmd.Start(); err != nil {
		p.x.t.Fatal(err)
	}
}

func (p *program) ready() {
	p.x.t.Helper()
	until(p.x.t, 20*time.Second, p.name+" to answer", func() bool {
		res, err := http.Get("http://" + p.addr + p.health)
		if err != nil {
			return false
		}
		res.Body.Close()
		return res.StatusCode == http.StatusOK
	})
}

func (p *program) stop(s syscall.Signal) {
	if p.cmd != nil && p.cmd.ProcessState == nil {
		_ = p.cmd.Process.Signal(s)
		_ = p.cmd.Wait()
	}
}

// valve is a way to Redis that can be shut. Then nothing answers, and nothing breaks.
type valve struct {
	url  string
	mu   sync.Mutex
	shut bool
	open *sync.Cond
}

func (x *inox) valve() *valve {
	x.t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		x.t.Fatal(err)
	}
	v := &valve{}
	v.open = sync.NewCond(&v.mu)
	x.t.Cleanup(func() {
		v.turn(true)
		l.Close()
	})
	at := *x.redisURL
	to := at.Host
	at.Host = l.Addr().String()
	v.url = at.String()
	pass := func(dst, src net.Conn) {
		defer dst.Close()
		b := make([]byte, 64<<10)
		for {
			n, err := src.Read(b)
			if err != nil {
				return
			}
			v.mu.Lock()
			for v.shut {
				v.open.Wait()
			}
			v.mu.Unlock()
			if _, err := dst.Write(b[:n]); err != nil {
				return
			}
		}
	}
	go func() {
		for {
			from, err := l.Accept()
			if err != nil {
				return
			}
			redis, err := net.Dial("tcp", to)
			if err != nil {
				from.Close()
				continue
			}
			go pass(redis, from)
			go pass(from, redis)
		}
	}()
	return v
}

func (v *valve) turn(open bool) {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.shut = !open
	v.open.Broadcast()
}

func until(t *testing.T, most time.Duration, what string, is func() bool) {
	t.Helper()
	for end := time.Now().Add(most); !is(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("waited %v for %s", most, what)
		}
	}
}

// person is somebody signed in, with one tab at one table.
type person struct {
	x                 *inox
	id, name, session string

	mu     sync.Mutex
	conn   *websocket.Conn
	last   game.State
	came   time.Time // when last did
	code   int       // the socket was closed with, or 1 if it broke
	play   func(s game.State) *poker.Action
	heard  func(p *person, s game.State)
	failed []string
}

func (x *inox) person(name string) *person {
	x.t.Helper()
	store := auth.NewSessionStore(x.redis)
	id, err := store.GenerateSessionID()
	if err != nil {
		x.t.Fatal(err)
	}
	p := &person{x: x, id: testdb.User(x.t, x.db, name), name: name, session: id}
	if err := store.Create(x.t.Context(), &domain.Session{
		ID: id, UserID: p.id, Username: name, Role: "user", CreatedAt: time.Now(), ExpiresAt: time.Now().Add(time.Hour),
	}); err != nil {
		x.t.Fatal(err)
	}
	x.t.Cleanup(func() { _ = store.Delete(context.Background(), id) })
	return p
}

// ask sends a request to one of the programs and reads the answer into out.
func (p *person) ask(to *program, method, path string, body, out any) int {
	p.x.t.Helper()
	b, err := json.Marshal(body)
	if err != nil {
		p.x.t.Fatal(err)
	}
	req, err := http.NewRequest(method, "http://"+to.addr+path, bytes.NewReader(b))
	if err != nil {
		p.x.t.Fatal(err)
	}
	req.Header.Set("X-Session-ID", p.session)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		p.x.t.Fatal(err)
	}
	defer res.Body.Close()
	answer, err := io.ReadAll(res.Body)
	if err != nil {
		p.x.t.Fatal(err)
	}
	if res.StatusCode >= 300 {
		p.x.t.Logf("%s %s %s: %d %s", p.name, method, path, res.StatusCode, answer)
	} else if out != nil {
		if err := json.Unmarshal(answer, out); err != nil {
			p.x.t.Fatalf("%s %s: %s: %v", method, path, answer, err)
		}
	}
	return res.StatusCode
}

func (p *person) must(to *program, method, path string, body, out any) {
	p.x.t.Helper()
	if code := p.ask(to, method, path, body, out); code >= 300 {
		p.x.t.Fatalf("%s can't %s %s: %d", p.name, method, path, code)
	}
}

// open connects to a table, giving the mark of what they last saw of it.
func (p *person) open(table string) error {
	p.mu.Lock()
	seen := p.last.Mark
	p.mu.Unlock()
	conn, res, err := websocket.DefaultDialer.Dial(fmt.Sprintf("ws://%s/api/v1/games/tables/%s/ws?session_id=%s&seen=%s",
		p.x.games.addr, table, p.session, url.QueryEscape(seen)), nil)
	if err != nil {
		return err
	}
	res.Body.Close()
	p.mu.Lock()
	p.conn, p.code, p.last = conn, 0, game.State{}
	p.mu.Unlock()
	p.x.t.Cleanup(func() { conn.Close() })
	go p.listen(conn)
	return nil
}

func (p *person) listen(conn *websocket.Conn) {
	for {
		var m struct {
			Type    string
			Payload json.RawMessage
		}
		err := conn.ReadJSON(&m)
		p.mu.Lock()
		if err != nil {
			p.code = 1
			if closed, ok := err.(*websocket.CloseError); ok {
				p.code = closed.Code
			}
			p.mu.Unlock()
			return
		}
		switch m.Type {
		case "GAME_BEAT":
			p.say("GAME_BEAT", nil)
		case "GAME_REJECTED":
			p.failed = append(p.failed, string(m.Payload))
		case "GAME_STATE":
			var s game.State
			if err := json.Unmarshal(m.Payload, &s); err != nil {
				p.failed = append(p.failed, err.Error())
				break
			}
			if note := peeks(p.id, s); note != "" {
				p.failed = append(p.failed, note)
			}
			p.last, p.came = s, time.Now()
			if p.heard != nil {
				p.heard(p, s)
			}
			if p.play != nil && s.Me.Options != nil {
				if a := p.play(s); a != nil {
					p.say("GAME_ACTION", map[string]any{"hand": s.Hand.Number, "turn": s.Hand.Turn, "action": a.Kind, "to": a.To})
				}
			}
		}
		p.mu.Unlock()
	}
}

// peeks is what somebody was sent that isn't for them, in a live hand.
func peeks(id string, s game.State) string {
	if s.Hand == nil || s.Hand.FaceUp {
		return ""
	}
	for _, hp := range s.Hand.Players {
		if _, seen := s.Hand.Cards[hp.Seat]; seen && hp.ID != id && !slices.Contains(s.Hand.Shown, hp.Seat) {
			return fmt.Sprintf("was sent the cards of %s in hand %d", hp.Name, s.Hand.Number)
		}
	}
	return ""
}

// say needs the lock.
func (p *person) say(kind string, payload any) {
	_ = p.conn.WriteJSON(map[string]any{"type": kind, "payload": payload})
}

func (p *person) do(kind string, payload any) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.say(kind, payload)
}

func (p *person) state() game.State {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.last
}

func (p *person) closed() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.code
}

func (p *person) plays(f func(s game.State) *poker.Action) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.play = f
	if f != nil && p.last.Me.Options != nil {
		if a := f(p.last); a != nil {
			p.say("GAME_ACTION", map[string]any{"hand": p.last.Hand.Number, "turn": p.last.Hand.Turn, "action": a.Kind, "to": a.To})
		}
	}
}

// waits until what somebody sees is so.
func (p *person) waits(what string, most time.Duration, is func(s game.State) bool) game.State {
	p.x.t.Helper()
	until(p.x.t, most, p.name+" to see "+what, func() bool { return is(p.state()) })
	return p.state()
}

// calm is a player who checks or calls.
func calm(s game.State) *poker.Action {
	if s.Me.Options.Check {
		return &poker.Action{Kind: poker.Check}
	}
	return &poker.Action{Kind: poker.Call}
}

// table opens one for these people, the first its owner, and sits them down.
func (x *inox) table(s map[string]any, people ...*person) string {
	x.t.Helper()
	var made game.TableInfo
	people[0].must(x.games, "POST", "/api/v1/games/tables", map[string]any{"name": "Friday poker", "settings": s}, &made)
	for i, p := range people {
		if i > 0 {
			p.must(x.server, "POST", "/api/v1/rooms/"+made.ID+"/join", nil, nil)
		}
		if err := p.open(made.ID); err != nil {
			x.t.Fatal(err)
		}
		p.waits("the table", 5*time.Second, func(s game.State) bool { return s.ID == made.ID })
		p.do("GAME_SIT", map[string]any{"seat": i})
		p.waits("their seat", 5*time.Second, func(s game.State) bool { return s.Me.Seat == i })
	}
	return made.ID
}

// fine fails the test for anything anybody was refused or shouldn't have been sent.
func (x *inox) fine(people ...*person) {
	x.t.Helper()
	for _, p := range people {
		p.mu.Lock()
		for _, f := range p.failed {
			x.t.Errorf("%s: %s", p.name, f)
		}
		p.mu.Unlock()
	}
}

func chips(s game.State) (n int) {
	for _, seat := range s.Seats {
		if seat != nil {
			n += seat.Chips
		}
	}
	return n
}
