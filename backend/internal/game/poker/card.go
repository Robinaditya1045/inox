// Package poker is the rules of No-Limit Texas Hold'em, and nothing else: no clock, no
// network, no database. Given a hand and a move it returns the next hand, so it can be
// tested with many thousands of hands a second.
//
// Where the spec is silent it follows the Poker TDA rules, 2026 version (pokertda.com).
// Rule numbers in comments are from there.
package poker

import (
	crand "crypto/rand"
	"encoding/binary"
	"fmt"
	"math/rand/v2"
	"strings"
)

const (
	rankLetters = "23456789TJQKA"
	suitLetters = "cdhs"
)

// Card is one of the 52. Its name is a rank and a suit: "Ks", "Th", "2c".
type Card uint8

// ParseCard reads a card's name.
func ParseCard(s string) (Card, error) {
	if len(s) == 2 {
		rank, suit := strings.IndexByte(rankLetters, s[0]), strings.IndexByte(suitLetters, s[1])
		if rank >= 0 && suit >= 0 {
			return Card(rank*4 + suit), nil
		}
	}
	return 0, fmt.Errorf("%q is not a card", s)
}

// Rank is 2 to 14, the ace being the highest.
func (c Card) Rank() int { return int(c)/4 + 2 }

// Suit is 0 to 3: clubs, diamonds, hearts, spades.
func (c Card) Suit() int { return int(c) % 4 }

func (c Card) String() string {
	return string([]byte{rankLetters[c/4], suitLetters[c%4]})
}

func (c Card) MarshalText() ([]byte, error) { return []byte(c.String()), nil }

func (c *Card) UnmarshalText(b []byte) error {
	card, err := ParseCard(string(b))
	if err != nil {
		return err
	}
	*c = card
	return nil
}

// Deck is all 52 cards in the order they will come.
type Deck [52]Card

// Shuffle deals with any source of random numbers. Every order is equally likely if
// the source is fair.
func Shuffle(src rand.Source) Deck {
	var d Deck
	for i := range d {
		d[i] = Card(i)
	}
	rand.New(src).Shuffle(len(d), func(i, j int) { d[i], d[j] = d[j], d[i] })
	return d
}

// Secure is the operating system's own randomness, which nobody can predict.
func Secure() rand.Source { return secure{} }

type secure struct{}

func (secure) Uint64() uint64 {
	var b [8]byte
	crand.Read(b[:]) // it never returns an error: without randomness the program stops
	return binary.LittleEndian.Uint64(b[:])
}
