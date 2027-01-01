package game

import "time"

func (t *Table) everyoneIsBack() bool { return true }
func (t *Table) thaw(now time.Time)   { t.stopped = time.Time{} }
