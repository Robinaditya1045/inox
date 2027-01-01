package game

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
)

// Position is a decision at a table.
type Position struct {
	Table      string
	Hand, Turn int
}

// after says whether a position comes later than another at the same table.
func (p Position) after(q Position) bool {
	return p.Hand > q.Hand || p.Hand == q.Hand && p.Turn > q.Turn
}

// Marks signs positions. Every page is sent the mark of the newest it has seen and gives
// it back when it reconnects, so a table that was loaded from an old copy finds out. It is
// signed because a later position cancels the hand, which somebody losing might like.
type Marks struct{ key []byte }

// NewMarks makes its own key from a secret that is used for other things too.
func NewMarks(secret string) Marks {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte("inox game marks"))
	return Marks{m.Sum(nil)}
}

// Sign is the mark of a position.
func (m Marks) Sign(p Position) string {
	text := fmt.Sprintf("%s.%d.%d", p.Table, p.Hand, p.Turn)
	return text + "." + m.mac(text)
}

// Read is the position a mark stands for, if it is one of ours.
func (m Marks) Read(mark string) (p Position, ok bool) {
	i := strings.LastIndexByte(mark, '.')
	if i < 0 || !hmac.Equal([]byte(mark[i+1:]), []byte(m.mac(mark[:i]))) {
		return Position{}, false
	}
	part := strings.Split(mark[:i], ".")
	if len(part) != 3 {
		return Position{}, false
	}
	p.Table = part[0]
	p.Hand, _ = strconv.Atoi(part[1])
	p.Turn, _ = strconv.Atoi(part[2])
	return p, true
}

func (m Marks) mac(text string) string {
	h := hmac.New(sha256.New, m.key)
	h.Write([]byte(text))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil)[:16])
}
