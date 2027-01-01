package poker

import (
	"go/parser"
	"go/token"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// The rules know nothing of time, networks, databases or logs. That is what makes them
// testable, and what keeps a hand from depending on when it is played.
func TestTheRulesStandAlone(t *testing.T) {
	banned := []string{"time", "net", "net/http", "database/sql", "log", "log/slog", "os", "context", "sync"}
	files, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	checked := 0
	for _, f := range files {
		if !strings.HasSuffix(f.Name(), ".go") || strings.HasSuffix(f.Name(), "_test.go") {
			continue
		}
		checked++
		parsed, err := parser.ParseFile(token.NewFileSet(), f.Name(), nil, parser.ImportsOnly)
		if err != nil {
			t.Fatal(err)
		}
		for _, i := range parsed.Imports {
			path, _ := strconv.Unquote(i.Path.Value)
			if slices.Contains(banned, path) || strings.Contains(strings.Split(path, "/")[0], ".") {
				t.Errorf("%s imports %s", f.Name(), path)
			}
		}
	}
	if checked < 7 {
		t.Errorf("only %d files were checked", checked)
	}
}
