package game

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"

	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/api/respond"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/room"
)

// Book is everything the routes read and write besides the tables themselves. Postgres is
// the real one.
type Book interface {
	History
	Members
	Tables(ctx context.Context, user string) ([]TableInfo, error)
	Create(ctx context.Context, owner, name string, private bool, s Settings) (string, error)
	SaveSettings(ctx context.Context, room string, s Settings) error
	Hands(ctx context.Context, room, reader string, before, limit int) ([]PastHand, error)
	Sessions(ctx context.Context, room string) ([]PastSession, error)
	Mine(ctx context.Context, user string) ([]PastSession, error)
}

// Routes is the games program's side of the API.
type Routes struct {
	Floor  *Floor
	Book   Book
	Access Access
}

const (
	maxBody    = 4 << 10
	usualHands = 20
	mostHands  = 50
)

type route struct {
	pattern string
	handle  func(w http.ResponseWriter, r *http.Request, who *domain.Session)
	open    bool // to people who can't see Games
}

func (a *Routes) list() []route {
	const at = "/api/v1/games"
	return []route{
		{"GET " + at + "/access", a.access, true},
		{"GET " + at + "/tables", a.tables, false},
		{"POST " + at + "/tables", a.create, false},
		{"PATCH " + at + "/tables/{id}/settings", a.settings, false},
		{"GET " + at + "/tables/{id}/hands", a.hands, false},
		{"GET " + at + "/tables/{id}/sessions", a.sessions, false},
		{"GET " + at + "/tables/{id}/ws", a.play, false},
		{"GET " + at + "/sessions", a.mine, false},
	}
}

// Handler serves every route. Login puts the session of whoever asks in the context, or
// answers for itself.
func (a *Routes) Handler(login func(http.Handler) http.Handler) http.Handler {
	mux := http.NewServeMux()
	for _, r := range a.list() {
		mux.Handle(r.pattern, login(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			who, ok := middleware.GetSessionFromContext(req.Context())
			switch {
			case !ok:
				respond.WriteError(w, http.StatusUnauthorized, "unauthorized")
			case !r.open && !a.Access.Allows(who.Username):
				respond.WriteError(w, http.StatusForbidden, "Games isn't open to everyone yet.")
			default:
				r.handle(w, req, who)
			}
		})))
	}
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		respond.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	return middleware.CORS(middleware.RequestLogger(mux))
}

func (a *Routes) access(w http.ResponseWriter, _ *http.Request, who *domain.Session) {
	respond.WriteJSON(w, http.StatusOK, map[string]bool{"allowed": a.Access.Allows(who.Username)})
}

// listed is a table with what is going on at it right now.
type listed struct {
	TableInfo
	Players []Person `json:"players"`
	Hand    int      `json:"hand"`
	Playing bool     `json:"playing"`
}

func (a *Routes) tables(w http.ResponseWriter, r *http.Request, who *domain.Session) {
	infos, err := a.Book.Tables(r.Context(), who.UserID)
	if err != nil {
		fail(w, r, err)
		return
	}
	now := a.Floor.Summaries()
	all := make([]listed, 0, len(infos))
	for _, info := range infos {
		one := listed{TableInfo: info, Players: []Person{}}
		if s, open := now[info.ID]; open {
			one.Settings, one.Hand, one.Playing = s.Settings, s.Hand, s.Playing
			one.Players = append(one.Players, s.Players...)
		}
		all = append(all, one)
	}
	respond.WriteJSON(w, http.StatusOK, all)
}

func (a *Routes) create(w http.ResponseWriter, r *http.Request, who *domain.Session) {
	ask := struct {
		Name     string   `json:"name"`
		Private  bool     `json:"is_private"`
		Settings Settings `json:"settings"`
	}{Settings: Defaults()} // whatever they leave out stays as it usually is
	if !read(w, r, &ask) {
		return
	}
	name, err := room.CleanRoomName(ask.Name)
	if err != nil {
		respond.WriteError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := ask.Settings.Check(); err != nil {
		fail(w, r, err)
		return
	}
	id, err := a.Book.Create(r.Context(), who.UserID, name, ask.Private, ask.Settings)
	if err != nil {
		fail(w, r, err)
		return
	}
	respond.WriteJSON(w, http.StatusCreated, TableInfo{
		ID: id, Name: name, Private: ask.Private, Owner: who.UserID, Role: domain.RoleOwner, Settings: ask.Settings,
	})
}

func (a *Routes) settings(w http.ResponseWriter, r *http.Request, who *domain.Session) {
	id := r.PathValue("id")
	role, ok := a.member(w, r, who)
	if !ok {
		return
	}
	if !runsTables(role) {
		respond.WriteError(w, http.StatusForbidden, "Only a host can change the settings.")
		return
	}
	kept, err := a.Book.Kept(r.Context(), id)
	if err != nil {
		fail(w, r, err)
		return
	}
	s := kept.Settings
	if !read(w, r, &s) {
		return
	}
	// The table first: it refuses to take away a seat somebody is in.
	if err := a.Floor.Change(r.Context(), id, s); err != nil {
		fail(w, r, err)
		return
	}
	if err := a.Book.SaveSettings(r.Context(), id, s); err != nil {
		fail(w, r, err)
		return
	}
	// And again, for a table that opened in between and read the old ones.
	if err := a.Floor.Change(r.Context(), id, s); err != nil {
		fail(w, r, err)
		return
	}
	respond.WriteJSON(w, http.StatusOK, s)
}

func (a *Routes) hands(w http.ResponseWriter, r *http.Request, who *domain.Session) {
	if _, ok := a.member(w, r, who); !ok {
		return
	}
	hands, err := a.Book.Hands(r.Context(), r.PathValue("id"), who.UserID,
		number(r, "before", 0, 1<<30), number(r, "limit", usualHands, mostHands))
	list(w, r, hands, err)
}

func (a *Routes) sessions(w http.ResponseWriter, r *http.Request, who *domain.Session) {
	if _, ok := a.member(w, r, who); !ok {
		return
	}
	sessions, err := a.Book.Sessions(r.Context(), r.PathValue("id"))
	list(w, r, sessions, err)
}

func (a *Routes) mine(w http.ResponseWriter, r *http.Request, who *domain.Session) {
	sessions, err := a.Book.Mine(r.Context(), who.UserID)
	list(w, r, sessions, err)
}

var upgrader = websocket.Upgrader{
	ReadBufferSize: MaxMessage, WriteBufferSize: 4 << 10,
	// Another website must not play in somebody's name.
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		return origin == "" || middleware.IsOriginAllowed(origin)
	},
}

// play is the connection a table is played over. A page can't read why a socket was
// refused, only how an open one was closed, so that is how it is told.
func (a *Routes) play(w http.ResponseWriter, r *http.Request, who *domain.Session) {
	id := r.PathValue("id")
	roster, err := a.Book.Roster(r.Context(), id)
	if err != nil && !errors.Is(err, ErrRoomGone) {
		fail(w, r, err)
		return
	}
	socket, upErr := upgrader.Upgrade(w, r, nil)
	if upErr != nil {
		return // and it has answered
	}
	socket.SetReadLimit(MaxMessage)
	p := Person{ID: who.UserID, Name: who.Username}
	if who.AvatarURL != nil {
		p.Avatar = *who.AvatarURL
	}
	role, in := roster.Roles[who.UserID]
	c := NewConn(socket, p, role)
	c.Seen = r.URL.Query().Get("seen")
	switch {
	case err != nil:
		c.close(CloseRoomGone, "")
	case !in:
		c.close(CloseRemoved, "")
	default:
		a.Floor.Serve(r.Context(), id, c)
		return
	}
	c.write()
}

// member is the role of whoever asks, or an answer that they aren't in the room.
func (a *Routes) member(w http.ResponseWriter, r *http.Request, who *domain.Session) (domain.Role, bool) {
	roster, err := a.Book.Roster(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(w, r, err)
		return "", false
	}
	role, in := roster.Roles[who.UserID]
	if !in {
		respond.WriteError(w, http.StatusForbidden, "You aren't at this table.")
	}
	return role, in
}

func read(w http.ResponseWriter, r *http.Request, into any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody)).Decode(into); err != nil {
		respond.WriteError(w, http.StatusBadRequest, "invalid request body")
		return false
	}
	return true
}

// number is a positive number from the query, or the usual one.
func number(r *http.Request, name string, usual, most int) int {
	n, err := strconv.Atoi(r.URL.Query().Get(name))
	if err != nil || n <= 0 {
		return usual
	}
	return min(n, most)
}

func list[T any](w http.ResponseWriter, r *http.Request, all []T, err error) {
	if err != nil {
		fail(w, r, err)
		return
	}
	if all == nil {
		all = []T{}
	}
	respond.WriteJSON(w, http.StatusOK, all)
}

func fail(w http.ResponseWriter, r *http.Request, err error) {
	refusal := (*Refusal)(nil)
	switch {
	case errors.As(err, &refusal):
		respond.WriteError(w, http.StatusBadRequest, refusal.Message)
	case errors.Is(err, ErrRoomGone):
		respond.WriteError(w, http.StatusNotFound, "There is no such table.")
	default:
		slog.Error("a games request failed", "path", r.URL.Path, "error", err)
		respond.WriteError(w, http.StatusInternalServerError, "Something went wrong. Try again in a moment.")
	}
}
