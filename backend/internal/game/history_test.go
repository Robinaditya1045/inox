package game

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/inox/inox/backend/internal/database/testdb"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
	"github.com/inox/inox/backend/internal/room"
)

// archive is a real database with a table in it that ana owns and ben and cleo belong to.
type archive struct {
	*Postgres
	t              *testing.T
	room           string
	ana, ben, cleo string
}

func inPostgres(t *testing.T) *archive {
	t.Helper()
	db := testdb.New(t)
	a := &archive{Postgres: NewPostgres(db), t: t, ana: testdb.User(t, db, "ana"), ben: testdb.User(t, db, "ben"), cleo: testdb.User(t, db, "cleo")}
	a.room = a.newTable("Friday poker", false, Defaults())
	for _, user := range []string{a.ben, a.cleo} {
		if err := room.NewRoomRepository(db).AddMember(t.Context(), &domain.RoomMember{RoomID: a.room, UserID: user, Role: domain.RoleMember}); err != nil {
			t.Fatal(err)
		}
	}
	return a
}

func (a *archive) newTable(name string, private bool, s Settings) string {
	a.t.Helper()
	id, err := a.Create(a.t.Context(), a.ana, name, private, s)
	if err != nil {
		a.t.Fatal(err)
	}
	return id
}

func (a *archive) write(records ...Record) {
	a.t.Helper()
	for _, r := range records {
		if err := a.Write(a.t.Context(), r); err != nil {
			a.t.Fatalf("record %d: %v", r.ID, err)
		}
	}
}

func (a *archive) hands(user string) []PastHand {
	a.t.Helper()
	hands, err := a.Hands(a.t.Context(), a.room, user, 0, 20)
	if err != nil {
		a.t.Fatal(err)
	}
	return hands
}

// evening is a table where ana and ben have played one hand, which ben folded.
func (a *archive) evening() (*Table, time.Time) {
	a.t.Helper()
	now := time.Date(2027, 1, 2, 20, 0, 0, 0, time.UTC)
	t := NewTable(a.room, "Friday poker", Defaults())
	ana, ben := Person{ID: a.ana, Name: "ana"}, Person{ID: a.ben, Name: "ben"}
	t.Arrive(ana, domain.RoleOwner, now)
	t.Arrive(ben, domain.RoleMember, now)
	for i, who := range []Person{ana, ben} {
		if err := t.Sit(who.ID, i, false, now); err != nil {
			a.t.Fatal(err)
		}
	}
	a.play(t, &now)
	return t, now
}

// play deals a hand that whoever is first to act folds.
func (a *archive) play(t *Table, now *time.Time) {
	a.t.Helper()
	if !t.Running {
		if err := t.Host(a.ana, HostCommand{Do: "start"}, *now); err != nil {
			a.t.Fatal(err)
		}
	}
	for t.Hand == nil || t.Hand.Result != nil {
		*now = now.Add(time.Second)
		t.Advance(*now)
	}
	if err := t.Act(t.Dealt[t.Hand.Turn].ID, t.Number, t.Turn, poker.Action{Kind: poker.Fold}, *now); err != nil {
		a.t.Fatal(err)
	}
}

func TestHandHistoryHidesWhatWasHidden(t *testing.T) {
	a := inPostgres(t)
	table, now := a.evening()
	a.write(table.Records...)
	winner := table.Dealt[table.Hand.Result.Pots[0].Wins[0].Seat].ID
	loser := a.ana
	if winner == loser {
		loser = a.ben
	}

	sees := func(user string) map[string]bool {
		t.Helper()
		got := map[string]bool{}
		hands := a.hands(user)
		if len(hands) != 1 || hands[0].Number != 1 || len(hands[0].Players) != 2 || len(hands[0].Moves) != 3 {
			t.Fatalf("the history is %+v", hands)
		}
		for _, p := range hands[0].Players {
			got[p.ID] = p.Cards != nil
			if p.Cards != nil && *p.Cards != table.Hand.Hole(p.Seat) {
				t.Errorf("%s had %v, not %v", p.Name, table.Hand.Hole(p.Seat), *p.Cards)
			}
		}
		return got
	}
	if got, want := sees(winner), (map[string]bool{winner: true, loser: false}); !reflect.DeepEqual(got, want) {
		t.Errorf("the winner sees cards of %v, want %v", got, want)
	}
	if got, want := sees(loser), (map[string]bool{winner: false, loser: true}); !reflect.DeepEqual(got, want) {
		t.Errorf("who folded sees cards of %v, want %v", got, want)
	}
	if got, want := sees(a.cleo), (map[string]bool{winner: false, loser: false}); !reflect.DeepEqual(got, want) {
		t.Errorf("somebody watching sees cards of %v, want %v", got, want)
	}

	// The winner shows, which writes the same hand again.
	before := len(table.Records)
	if err := table.Show(winner, table.Number, now); err != nil {
		t.Fatal(err)
	}
	a.write(table.Records[before:]...)
	if got, want := sees(a.cleo), (map[string]bool{winner: true, loser: false}); !reflect.DeepEqual(got, want) {
		t.Errorf("after the winner showed, somebody watching sees cards of %v, want %v", got, want)
	}
	// The record from before they showed arrives once more, as after a crash.
	a.write(table.Records[before-1])
	if got := sees(a.cleo); !got[winner] {
		t.Error("cards that were shown are hidden again")
	}
}

func TestWritingAHandTwiceChangesNothing(t *testing.T) {
	a := inPostgres(t)
	table, now := a.evening()
	a.play(table, &now)
	if len(table.Records) != 2 {
		t.Fatalf("%d records", len(table.Records))
	}
	kept := func() *Kept {
		k, err := a.Kept(t.Context(), a.room)
		if err != nil {
			t.Fatal(err)
		}
		return k
	}
	a.write(table.Records...)
	first, hands := kept(), a.hands(a.ana)
	a.write(table.Records...)
	a.write(table.Records[0]) // and an old one by itself
	if again := kept(); !reflect.DeepEqual(again, first) {
		t.Errorf("was %+v, is %+v", first.Session, again.Session)
	}
	if again := a.hands(a.ana); !reflect.DeepEqual(again, hands) || len(again) != 2 || again[0].Number != 2 {
		t.Errorf("was %+v, is %+v", hands, again)
	}

	// What comes back is what was there.
	if first.Number != 2 || first.Name != "Friday poker" || first.Settings != Defaults() || first.Session.Hands != 2 {
		t.Errorf("kept %+v", first)
	}
	if want := map[string]int{a.ana: 0, a.ben: 1}; !reflect.DeepEqual(first.Seats, want) {
		t.Errorf("seats %v, want %v", first.Seats, want)
	}
	for user, p := range table.Session.Players {
		if got := first.Session.Players[user]; got == nil || got.Chips != p.Chips || got.Taken != p.Taken || got.Hands != 2 || got.Name != p.Name {
			t.Errorf("%s is %+v, want %+v", p.Name, got, p)
		}
	}
}

// After a crash an old copy of a table can play a hand again that was already over. What
// was folded the first time isn't shown because of how it went the second time.
func TestAHandPlayedAgainShowsNothingNew(t *testing.T) {
	a := inPostgres(t)
	table, now := a.evening()
	a.write(table.Records...)
	before := a.hands(a.cleo)

	again := table.Records[0]
	hand := *again.Hand
	hand.Ended, hand.Players = now.Add(time.Minute), slices.Clone(hand.Players)
	for i := range hand.Players {
		hand.Players[i].Shown = true
	}
	again.Hand = &hand
	a.write(again)
	if after := a.hands(a.cleo); !reflect.DeepEqual(after, before) {
		t.Errorf("the history was\n%+v\nand is\n%+v", before, after)
	}
}

func TestVoiceCountsAreKept(t *testing.T) {
	a := inPostgres(t)
	table, now := a.evening()
	table.HeardVoice(a.ana, "understood")
	a.play(table, &now)
	table.HeardVoice(a.ben, "cancelled")
	table.HeardVoice(a.ben, "missed")
	a.play(table, &now)
	a.write(table.Records...)
	a.write(table.Records[1]) // again, and late
	k, err := a.Kept(t.Context(), a.room)
	if err != nil {
		t.Fatal(err)
	}
	if want := (VoiceCounts{Understood: 1, Cancelled: 1, Missed: 1}); k.Session.Voice != want {
		t.Errorf("kept %+v, want %+v", k.Session.Voice, want)
	}
}

func TestASessionThatEndedStaysEnded(t *testing.T) {
	a := inPostgres(t)
	table, now := a.evening()
	a.write(table.Records...)
	if rooms, err := a.Unfinished(t.Context()); err != nil || !reflect.DeepEqual(rooms, []string{a.room}) {
		t.Errorf("unfinished: %v, %v", rooms, err)
	}
	if err := table.Host(a.ana, HostCommand{Do: "end"}, now); err != nil {
		t.Fatal(err)
	}
	for i := 0; table.Session != nil && table.Session.Ended.IsZero() && i < 60; i++ {
		now = now.Add(time.Second)
		table.Advance(now)
	}
	a.write(table.Records...)
	a.write(table.Records[0])
	if rooms, err := a.Unfinished(t.Context()); err != nil || len(rooms) != 0 {
		t.Errorf("unfinished after the end: %v, %v", rooms, err)
	}
	if k, err := a.Kept(t.Context(), a.room); err != nil || k.Session != nil || k.Ended != table.Last.ID || k.Number != 1 {
		t.Errorf("kept %+v, %v, want no session, and hand numbers that go on", k, err)
	}

	sessions, err := a.Sessions(t.Context(), a.room)
	if err != nil || len(sessions) != 1 || sessions[0].Hands != 1 || sessions[0].Ended.IsZero() || len(sessions[0].Players) != 2 {
		t.Fatalf("sessions: %+v, %v", sessions, err)
	}
	if p := sessions[0].Players; p[0].Chips-p[0].Taken != 5 || p[1].Chips-p[1].Taken != -5 {
		t.Errorf("players %+v, want the winner first", p)
	}

	// An older session whose end was never written doesn't come back to life.
	old := table.Records[0]
	old.Session.ID, old.Session.Started, old.Hand = uuid.NewString(), old.Session.Started.Add(-time.Hour), nil
	a.write(old)
	if rooms, _ := a.Unfinished(t.Context()); len(rooms) != 0 {
		t.Errorf("unfinished: %v", rooms)
	}
	if k, err := a.Kept(t.Context(), a.room); err != nil || k.Session != nil {
		t.Errorf("kept %+v, %v", k.Session, err)
	}
}

func TestARecordOutlivesItsRoom(t *testing.T) {
	a := inPostgres(t)
	for _, name := range []string{"some of it was written before", "none of it was"} {
		a.room = a.newTable("Friday poker", false, Defaults())
		table, now := a.evening()
		a.play(table, &now)
		if name == "some of it was written before" {
			a.write(table.Records[0])
		}
		if err := a.rooms.DeleteRoom(t.Context(), a.room); err != nil {
			t.Fatal(err)
		}
		table.Close(now)
		a.write(table.Records...)

		mine, err := a.Mine(t.Context(), a.ben)
		if err != nil || len(mine) != 1 || mine[0].Name != "Friday poker" || mine[0].Room != "" || mine[0].Hands != 2 {
			t.Errorf("%s: ben's record is %+v, %v", name, mine, err)
		}
		if others, err := a.Mine(t.Context(), a.cleo); err != nil || len(others) != 0 {
			t.Errorf("%s: cleo, who only watched, has %+v, %v", name, others, err)
		}
		if _, err := a.Kept(t.Context(), a.room); !errors.Is(err, ErrRoomGone) {
			t.Errorf("Kept = %v, want ErrRoomGone", err)
		}
		if _, err := a.Roster(t.Context(), a.room); !errors.Is(err, ErrRoomGone) {
			t.Errorf("Roster = %v, want ErrRoomGone", err)
		}
		if _, err := a.db.Exec(t.Context(), `DELETE FROM game_sessions`); err != nil {
			t.Fatal(err)
		}
	}
}

func TestWhoGotUpHasNoSeatToComeBackTo(t *testing.T) {
	a := inPostgres(t)
	table, now := a.evening()
	a.write(table.Records...)
	if err := table.Stand(a.ben, now); err != nil {
		t.Fatal(err)
	}
	table.Close(now)
	last := table.Records[len(table.Records)-1]
	last.Session.Ended = time.Time{} // as if the table were still open
	a.write(last)
	k, err := a.Kept(t.Context(), a.room)
	if err != nil || k.Session == nil || len(k.Session.Players) != 2 {
		t.Fatalf("kept %+v, %v", k, err)
	}
	if _, sits := k.Seats[a.ben]; sits {
		t.Errorf("seats %v, but ben got up", k.Seats)
	}
}

func TestSomebodyWhoDeletedTheirAccount(t *testing.T) {
	a := inPostgres(t)
	table, _ := a.evening()
	if _, err := a.db.Exec(t.Context(), `DELETE FROM users WHERE id = $1`, a.ben); err != nil {
		t.Fatal(err)
	}
	a.write(table.Records...)
	hands := a.hands(a.ana)
	if len(hands) != 1 || len(hands[0].Players) != 2 || hands[0].Players[1].Name != "ben" || hands[0].Players[1].ID != "" {
		t.Errorf("history: %+v", hands)
	}
}

func TestRosterAndRoles(t *testing.T) {
	a := inPostgres(t)
	got, err := a.Roster(t.Context(), a.room)
	want := Roster{Name: "Friday poker", Roles: map[string]domain.Role{a.ana: domain.RoleOwner, a.ben: domain.RoleMember, a.cleo: domain.RoleMember}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("roster %+v, %v, want %+v", got, err, want)
	}
	film := &domain.Room{Name: "Friday film", OwnerID: a.ana}
	if _, err := a.rooms.CreateRoomWithOwner(t.Context(), film, domain.DefaultPermissionsForRole(domain.RoleOwner)); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{film.ID, uuid.NewString(), "not-an-id"} {
		if _, err := a.Roster(t.Context(), id); !errors.Is(err, ErrRoomGone) {
			t.Errorf("roster of %s: %v, want ErrRoomGone", id, err)
		}
	}
}

func TestWhichTablesAreListed(t *testing.T) {
	a := inPostgres(t)
	quick := Defaults()
	quick.Act, quick.Small = 15, 25
	private := a.newTable("Just us", true, quick)

	list := func(user string) map[string]TableInfo {
		t.Helper()
		all, err := a.Tables(t.Context(), user)
		if err != nil {
			t.Fatal(err)
		}
		got := map[string]TableInfo{}
		for _, info := range all {
			got[info.Name] = info
		}
		return got
	}
	mine := list(a.ana)
	if len(mine) != 2 || mine["Just us"].ID != private || mine["Just us"].Settings != quick || !mine["Just us"].Private ||
		mine["Just us"].Role != domain.RoleOwner || mine["Friday poker"].Settings != Defaults() {
		t.Errorf("ana sees %+v", mine)
	}
	stranger := testdb.User(t, a.db, "dev")
	if got := list(stranger); len(got) != 1 || got["Friday poker"].Role != "" {
		t.Errorf("a stranger sees %+v, want only the public one", got)
	}

	// Settings that were never written, or can't be used any more, are the usual ones.
	for _, sql := range []string{`DELETE FROM game_tables`, `INSERT INTO game_tables (room_id, settings) SELECT id, '{"seats": 40}' FROM rooms`} {
		if _, err := a.db.Exec(t.Context(), sql); err != nil {
			t.Fatal(err)
		}
		if got := list(a.ana)["Just us"].Settings; got != Defaults() {
			t.Errorf("after %s: settings %+v", sql, got)
		}
		if k, err := a.Kept(t.Context(), private); err != nil || k.Settings != Defaults() {
			t.Errorf("after %s: kept %+v, %v", sql, k, err)
		}
	}
	if err := a.SaveSettings(t.Context(), private, quick); err != nil {
		t.Fatal(err)
	}
	if got := list(a.ana)["Just us"].Settings; got != quick {
		t.Errorf("settings %+v, want %+v", got, quick)
	}
}

func TestOldHandsComeAPageAtATime(t *testing.T) {
	a := inPostgres(t)
	table, now := a.evening()
	for table.Number < 5 {
		a.play(table, &now)
	}
	a.write(table.Records...)
	numbers := func(before, limit int) (got []int) {
		hands, err := a.Hands(t.Context(), a.room, a.ana, before, limit)
		if err != nil {
			t.Fatal(err)
		}
		for _, h := range hands {
			got = append(got, h.Number)
		}
		return got
	}
	if got := numbers(0, 2); !reflect.DeepEqual(got, []int{5, 4}) {
		t.Errorf("newest: %v", got)
	}
	if got := numbers(4, 20); !reflect.DeepEqual(got, []int{3, 2, 1}) {
		t.Errorf("older: %v", got)
	}
}

// A page must never find a null where it expects a list.
func TestHistoryHasNoNulls(t *testing.T) {
	a := inPostgres(t)
	table, _ := a.evening()
	a.write(table.Records...)
	sessions, _ := a.Sessions(context.Background(), a.room)
	mine, _ := a.Mine(context.Background(), a.cleo)
	for name, v := range map[string]any{"hands": a.hands(a.ana), "sessions": sessions, "mine": mine} {
		b, err := json.Marshal(v)
		if err != nil || strings.Contains(strings.ReplaceAll(string(b), `"cards":null`, ""), "null") {
			t.Errorf("%s: %s, %v", name, b, err)
		}
	}
}
