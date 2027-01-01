package game

import (
	"encoding/json"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/domain"
)

const (
	// The server sends a beat and the page answers it, rather than the page keeping its
	// own time, because browsers slow the timers of a tab in the background to one a minute.
	beatEvery = 5 * time.Second
	// silence is two beats without an answer, and a little: a dead connection.
	silence = 2*beatEvery + time.Second
	// writeWait is for a page that has stopped reading.
	writeWait = 10 * time.Second
	// perSecond is how many messages a page is heard for.
	perSecond = 10
	// MaxMessage is the size of the biggest message a page has a reason to send, and more.
	MaxMessage = 1024
)

// Codes a connection is closed with that the page acts on. For any other it connects again.
const (
	CloseRemoved  = 4001 // they are no longer a member of the room
	CloseRoomGone = 4004
)

// Socket is what a connection needs of a websocket.
type Socket interface {
	ReadMessage() (kind int, b []byte, err error)
	WriteMessage(kind int, b []byte) error
	SetReadDeadline(time.Time) error
	SetWriteDeadline(time.Time) error
	Close() error
}

// Conn is one browser tab at a table.
type Conn struct {
	Person Person
	Role   domain.Role
	// Seen is the mark of the newest table this page has had, if it was here before.
	Seen string

	socket Socket
	sent   int // tables so far; only the table's goroutine counts

	newest atomic.Pointer[State]
	fresh  chan struct{} // newest hasn't been sent
	notes  chan Rejected

	bye    chan struct{}
	once   sync.Once
	code   int
	reason string
}

// Rejected is why something a player asked for didn't happen.
type Rejected struct {
	For     string `json:"for"`            // the type of their message
	Hand    int    `json:"hand,omitempty"` // for a move, which decision it was for
	Turn    int    `json:"turn,omitempty"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// NewConn is a connection that Floor.Serve can take to a table.
func NewConn(s Socket, p Person, role domain.Role) *Conn {
	return &Conn{
		Person: p, Role: role, socket: s,
		fresh: make(chan struct{}, 1), notes: make(chan Rejected, perSecond), bye: make(chan struct{}),
	}
}

// show is the newest table for this page. It never waits: if an earlier one is still
// unsent, because the page is slow, that one is skipped.
func (c *Conn) show(s *State) {
	c.sent++
	s.N = c.sent
	c.newest.Store(s)
	select {
	case c.fresh <- struct{}{}:
	default:
	}
}

func (c *Conn) refuse(r Rejected) {
	select {
	case c.notes <- r:
	default: // a page that reads nothing doesn't need to know
	}
}

// close ends the connection, telling the page why. Only the first time counts.
func (c *Conn) close(code int, reason string) {
	c.once.Do(func() {
		c.code, c.reason = code, reason
		close(c.bye)
	})
}

// write sends whatever there is until the connection ends.
func (c *Conn) write() {
	beat := time.NewTicker(beatEvery)
	defer beat.Stop()
	defer c.socket.Close()
	for {
		var err error
		select {
		case <-c.bye:
			_ = c.socket.SetWriteDeadline(time.Now().Add(writeWait))
			_ = c.socket.WriteMessage(websocket.CloseMessage, websocket.FormatCloseMessage(c.code, c.reason))
			return
		case <-c.fresh:
			// Taken, so that one put there between the signal and now isn't sent twice.
			if s := c.newest.Swap(nil); s != nil {
				err = c.send("GAME_STATE", s)
			}
		case r := <-c.notes:
			err = c.send("GAME_REJECTED", r)
		case <-beat.C:
			err = c.send("GAME_BEAT", nil)
		}
		if err != nil {
			return
		}
	}
}

func (c *Conn) send(kind string, payload any) error {
	b, err := json.Marshal(struct {
		Type    string `json:"type"`
		Payload any    `json:"payload,omitempty"`
	}{kind, payload})
	if err != nil {
		return err
	}
	if err := c.socket.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
		return err
	}
	return c.socket.WriteMessage(websocket.TextMessage, b)
}

// read passes on what the page sends until the connection ends or goes quiet.
func (c *Conn) read(hear func(kind string, payload json.RawMessage)) {
	var second time.Time
	heard := 0
	for {
		if err := c.socket.SetReadDeadline(time.Now().Add(silence)); err != nil {
			return
		}
		_, b, err := c.socket.ReadMessage()
		if err != nil {
			return
		}
		var m struct {
			Type    string          `json:"type"`
			Payload json.RawMessage `json:"payload"`
		}
		if json.Unmarshal(b, &m) != nil || m.Type == "GAME_BEAT" {
			continue
		}
		now := time.Now()
		if now.Sub(second) >= time.Second {
			second, heard = now, 0
		}
		if heard++; heard <= perSecond {
			hear(m.Type, m.Payload)
		}
	}
}
