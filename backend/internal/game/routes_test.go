package game

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/domain"
)

var (
	openTable = uuid.NewString()
	deleted   = uuid.NewString()
)

// fakeBook is Postgres with one table in it, which ana owns and ben and cleo belong to.
type fakeBook struct {
	memHistory
	roles    map[string]domain.Role
	saving   func() // just before settings are saved
	mu       sync.Mutex
	settings Settings
	created  *TableInfo
	asked    string // what was read, and for whom
}

func (b *fakeBook) Roster(_ context.Context, room string) (Roster, error) {
	if room != openTable {
		return Roster{}, ErrRoomGone
	}
	return Roster{Name: "Friday poker", Roles: maps.Clone(b.roles)}, nil
}

func (b *fakeBook) Kept(_ context.Context, room string) (*Kept, error) {
	return &Kept{Name: "Friday poker", Settings: b.saved()}, nil
}

func (b *fakeBook) Tables(_ context.Context, user string) ([]TableInfo, error) {
	return []TableInfo{{ID: openTable, Name: "Friday poker", Role: b.roles[user], Settings: b.saved()}}, nil
}

func (b *fakeBook) Create(_ context.Context, owner, name string, private bool, s Settings) (string, error) {
	b.created = &TableInfo{Name: name, Private: private, Owner: owner, Settings: s}
	return "new", nil
}

func (b *fakeBook) SaveSettings(_ context.Context, room string, s Settings) error {
	if b.saving != nil {
		b.saving()
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.settings = s
	return nil
}

func (b *fakeBook) saved() Settings {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.settings
}

func (b *fakeBook) Hands(_ context.Context, room, reader string, before, limit int) ([]PastHand, error) {
	b.asked = fmt.Sprintf("hands for %s before %d, %d of them", reader, before, limit)
	return nil, nil
}

func (b *fakeBook) Sessions(_ context.Context, room string) ([]PastSession, error) {
	b.asked = "sessions"
	return nil, nil
}

func (b *fakeBook) Mine(_ context.Context, user string) ([]PastSession, error) {
	b.asked = "sessions of " + user
	return nil, nil
}

// site is the games program with everything around it made up, over real connections.
type site struct {
	t    *testing.T
	book *fakeBook
	*Routes
	*httptest.Server
}

func newSite(t *testing.T, mode, testers string) *site {
	t.Helper()
	access, err := ParseAccess(mode, testers)
	if err != nil {
		t.Fatal(err)
	}
	book := &fakeBook{
		memHistory: memHistory{kept: map[string]*Kept{}}, settings: Defaults(),
		roles: map[string]domain.Role{"ana": domain.RoleOwner, "ben": domain.RoleModerator, "cleo": domain.RoleMember},
	}
	floor := NewFloor(Deps{Store: &memStore{tables: map[string][]byte{}}, History: book, Members: book, Marks: NewMarks("secret")})
	s := &site{t: t, book: book, Routes: &Routes{Floor: floor, Book: book, Access: access}}
	// In place of the real login: whoever the header names is signed in.
	s.Server = httptest.NewServer(s.Handler(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			who := r.Header.Get("X-Who")
			if who == "" {
				http.Error(w, "who?", http.StatusUnauthorized)
				return
			}
			next.ServeHTTP(w, r.WithContext(middleware.WithSessionContext(r.Context(), &domain.Session{UserID: who, Username: who})))
		})
	}))
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		floor.Stop(ctx)
		s.Close()
	})
	return s
}

func (s *site) do(who, method, path, body string) (int, string) {
	s.t.Helper()
	req, err := http.NewRequest(method, s.URL+path, strings.NewReader(body))
	if err != nil {
		s.t.Fatal(err)
	}
	req.Header.Set("X-Who", who)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		s.t.Fatal(err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		s.t.Fatal(err)
	}
	return res.StatusCode, strings.TrimSpace(string(b))
}

func (s *site) dial(who, room, query string, header http.Header) (*websocket.Conn, int) {
	s.t.Helper()
	if header == nil {
		header = http.Header{}
	}
	header.Set("X-Who", who)
	c, res, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(s.URL, "http")+"/api/v1/games/tables/"+room+"/ws"+query, header)
	if err != nil {
		if res == nil {
			s.t.Fatal(err)
		}
		return nil, res.StatusCode
	}
	s.t.Cleanup(func() { c.Close() })
	_ = c.SetReadDeadline(time.Now().Add(5 * time.Second))
	return c, res.StatusCode
}

func TestEveryRouteObeysAccess(t *testing.T) {
	for _, c := range []struct {
		mode, testers, who string
		allowed            bool
	}{{"off", "", "ana", false}, {"testers", "ben, Cleo", "ana", false}, {"testers", "Ana", "ana", true}, {"on", "", "ana", true}} {
		s := newSite(t, c.mode, c.testers)
		routes := s.list()
		if len(routes) < 8 {
			t.Fatalf("only %d routes", len(routes))
		}
		for _, route := range routes {
			method, path, _ := strings.Cut(route.pattern, " ")
			path = strings.ReplaceAll(path, "{id}", openTable)
			if code, _ := s.do("", method, path, "{}"); code != http.StatusUnauthorized {
				t.Errorf("%s without login: %d", route.pattern, code)
			}
			code, body := s.do(c.who, method, path, "{}")
			if path == "/api/v1/games/access" {
				if want := fmt.Sprintf(`{"allowed":%v}`, c.allowed); code != http.StatusOK || body != want {
					t.Errorf("%s %q: %d %s, want %s", c.mode, c.testers, code, body, want)
				}
			} else if (code == http.StatusForbidden) == c.allowed {
				t.Errorf("%s with access %s %q: %d %s", route.pattern, c.mode, c.testers, code, body)
			}
		}
		if code, _ := s.do("", "GET", "/healthz", ""); code != http.StatusOK {
			t.Errorf("healthz: %d", code)
		}
	}
}

func TestOnlyMembersGetIn(t *testing.T) {
	s := newSite(t, "on", "")
	for _, path := range []string{"/hands", "/sessions"} {
		for who, want := range map[string]int{"cleo": http.StatusOK, "stranger": http.StatusForbidden} {
			s.book.asked = ""
			if code, body := s.do(who, "GET", "/api/v1/games/tables/"+openTable+path, ""); code != want || (s.book.asked != "") != (want == http.StatusOK) {
				t.Errorf("%s as %s: %d %s, want %d, and read %q", path, who, code, body, want, s.book.asked)
			}
		}
		// A film room is as unknown here as one that was deleted.
		for _, room := range []string{deleted, "not-an-id"} {
			if code, _ := s.do("cleo", "GET", "/api/v1/games/tables/"+room+path, ""); code != http.StatusNotFound {
				t.Errorf("%s of room %s: %d, want 404", path, room, code)
			}
		}
	}

	c, _ := s.dial("cleo", openTable, "", nil)
	var first struct {
		Type    string
		Payload State
	}
	if err := c.ReadJSON(&first); err != nil || first.Type != "GAME_STATE" || first.Payload.Name != "Friday poker" || first.Payload.Me.ID != "cleo" {
		t.Errorf("cleo was sent %+v, %v", first, err)
	}
	// The page can't read the status of a refused socket, and would try for ever.
	for _, no := range []struct {
		who, room string
		code      int
	}{{"stranger", openTable, CloseRemoved}, {"cleo", deleted, CloseRoomGone}} {
		c, _ := s.dial(no.who, no.room, "", nil)
		_, b, err := c.ReadMessage()
		if closed := (*websocket.CloseError)(nil); !errors.As(err, &closed) || closed.Code != no.code {
			t.Errorf("%s at %s got %q, %v, want to be closed with %d", no.who, no.room, b, err, no.code)
		}
	}
	// Another website can't play in somebody's name.
	if _, code := s.dial("cleo", openTable, "", http.Header{"Origin": {"https://elsewhere.example"}}); code != http.StatusForbidden {
		t.Errorf("from another site: %d, want 403", code)
	}
}

// The table is looked for before the settings are saved, and it can open in between.
func TestSettingsReachATableThatOpensMeanwhile(t *testing.T) {
	s := newSite(t, "on", "")
	shows := func(c *websocket.Conn, small int) {
		t.Helper()
		for {
			var m struct {
				Type    string
				Payload State
			}
			if err := c.ReadJSON(&m); err != nil {
				t.Fatalf("the table never showed a small blind of %d: %v", small, err)
			}
			if m.Type == "GAME_STATE" && m.Payload.Settings.Small == small {
				return
			}
		}
	}
	var c *websocket.Conn
	s.book.saving = func() {
		c, _ = s.dial("cleo", openTable, "", nil)
		shows(c, Defaults().Small)
	}
	if code, answer := s.do("ana", "PATCH", "/api/v1/games/tables/"+openTable+"/settings", `{"small": 7}`); code != http.StatusOK {
		t.Fatal(code, answer)
	}
	shows(c, 7)
}

func TestOnlyHostsChangeSettings(t *testing.T) {
	s := newSite(t, "on", "")
	path := "/api/v1/games/tables/" + openTable + "/settings"
	change := func(who, body string, want int) string {
		t.Helper()
		code, answer := s.do(who, "PATCH", path, body)
		if code != want {
			t.Errorf("%s with %s: %d %s, want %d", who, body, code, answer, want)
		}
		return answer
	}
	change("cleo", `{"small": 50, "start": 10000}`, http.StatusForbidden)
	change("stranger", `{"small": 50}`, http.StatusForbidden)
	if s.book.saved() != Defaults() {
		t.Errorf("settings are %+v", s.book.saved())
	}

	// With the table open, whoever is at it sees the change.
	c, _ := s.dial("cleo", openTable, "", nil)
	want := Defaults()
	want.Act = 60
	change("ana", `{"act": 60}`, http.StatusOK)
	for _, who := range []string{"ana", "ben"} {
		want.Small++
		want.Start = 100 * want.big()
		// What they don't mention stays as it was.
		got := change(who, fmt.Sprintf(`{"small": %d, "start": %d}`, want.Small, want.Start), http.StatusOK)
		var answer Settings
		if err := json.Unmarshal([]byte(got), &answer); err != nil || answer != want || s.book.saved() != want {
			t.Errorf("answered %s, kept %+v, want %+v", got, s.book.saved(), want)
		}
	}
	for {
		var m struct {
			Type    string
			Payload State
		}
		if err := c.ReadJSON(&m); err != nil {
			t.Fatalf("the table never showed the new settings: %v", err)
		}
		if m.Type == "GAME_STATE" && m.Payload.Settings == want {
			break
		}
	}

	if got := change("ana", `{"act": 5}`, http.StatusBadRequest); !strings.Contains(got, "15 to 60 seconds") {
		t.Errorf("answered %s", got)
	}
	change("ana", `{"act": "fast"}`, http.StatusBadRequest)
	change("ana", `{"x": "`+strings.Repeat("x", 10_000)+`"}`, http.StatusBadRequest)
	if s.book.saved() != want {
		t.Errorf("settings are %+v", s.book.saved())
	}
}

func TestCreatingATable(t *testing.T) {
	s := newSite(t, "on", "")
	code, body := s.do("cleo", "POST", "/api/v1/games/tables", `{"name": "  Just us ", "is_private": true, "settings": {"act": 15}}`)
	quick := Defaults()
	quick.Act = 15
	want := TableInfo{ID: "new", Name: "Just us", Private: true, Owner: "cleo", Role: domain.RoleOwner, Settings: quick}
	var got TableInfo
	if err := json.Unmarshal([]byte(body), &got); code != http.StatusCreated || err != nil || got != want {
		t.Errorf("%d %s, want %+v", code, body, want)
	}
	if c := s.book.created; c == nil || c.Name != "Just us" || c.Owner != "cleo" || c.Settings != quick || !c.Private {
		t.Errorf("made %+v", c)
	}
	s.book.created = nil
	for _, no := range []string{`{"name": "ab"}`, `{"name": "Friday", "settings": {"seats": 1}}`, `{`, ``} {
		if code, _ := s.do("cleo", "POST", "/api/v1/games/tables", no); code != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", no, code)
		}
	}
	if s.book.created != nil {
		t.Errorf("made %+v", s.book.created)
	}
}

func TestTheListOfTables(t *testing.T) {
	s := newSite(t, "on", "")
	type listed struct {
		TableInfo
		Players []Person
		Hand    int
		Playing bool
	}
	list := func() []listed {
		t.Helper()
		var got []listed
		code, body := s.do("cleo", "GET", "/api/v1/games/tables", "")
		if err := json.Unmarshal([]byte(body), &got); code != http.StatusOK || err != nil || len(got) != 1 {
			t.Fatalf("%d %s", code, body)
		}
		if !strings.Contains(body, `"players":[`) {
			t.Errorf("no list of players in %s", body)
		}
		return got
	}
	if got := list()[0]; got.ID != openTable || got.Role != domain.RoleMember || len(got.Players) != 0 || got.Playing {
		t.Errorf("before anyone came: %+v", got)
	}
	c, _ := s.dial("ana", openTable, "", nil)
	if err := c.WriteJSON(map[string]any{"type": "GAME_SIT", "payload": map[string]any{"seat": 2}}); err != nil {
		t.Fatal(err)
	}
	soon(t, "ana to be listed", func() bool {
		return reflect.DeepEqual(list()[0].Players, []Person{{ID: "ana", Name: "ana"}})
	})
}

func TestReadingHistory(t *testing.T) {
	s := newSite(t, "on", "")
	for path, want := range map[string]string{
		"/tables/" + openTable + "/hands":                      "hands for cleo before 0, 20 of them",
		"/tables/" + openTable + "/hands?before=7&limit=5":     "hands for cleo before 7, 5 of them",
		"/tables/" + openTable + "/hands?before=-1&limit=9999": "hands for cleo before 0, 50 of them",
		"/tables/" + openTable + "/hands?limit=x":              "hands for cleo before 0, 20 of them",
		"/tables/" + openTable + "/sessions":                   "sessions",
		"/sessions":                                            "sessions of cleo",
	} {
		code, body := s.do("cleo", "GET", "/api/v1/games"+path, "")
		if code != http.StatusOK || body != "[]" || s.book.asked != want {
			t.Errorf("%s: %d %s, asked for %q, want %q", path, code, body, s.book.asked, want)
		}
	}
}
