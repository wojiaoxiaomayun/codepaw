package main

import (
	"database/sql"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func testBoard(t *testing.T, dir string) *Board {
	t.Helper()
	s, err := openStore(dir)
	mustOK(t, err)
	b := &Board{store: s}
	t.Cleanup(b.closeStore)
	return b
}

func TestStoreUpgradeBackupsAndWindows(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "数据 #1")
	b := testBoard(t, dir)
	before, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	b2 := testBoard(t, dir)
	mustOK(t, b.store.write(func(tx *sql.Tx) error {
		_, err := tx.Exec("INSERT INTO state VALUES('test','saved')")
		return err
	}))
	after, err := b2.WorkspaceChanges(before.Version)
	mustOK(t, err)
	if after.State["test"] != "saved" || after.Version <= before.Version {
		t.Fatal(after)
	}
	same, err := b.WorkspaceChanges(after.Version)
	mustOK(t, err)
	if same.State != nil {
		t.Fatal("returned an unchanged snapshot")
	}
	if err = b.store.upgrade(append(append([]string{}, schema...), "DELETE FROM state; BAD SQL")); err == nil {
		t.Fatal("accepted broken migration")
	}
	snap, err := b.WorkspaceChanges(0)
	mustOK(t, err)
	if snap.State["test"] != "saved" {
		t.Fatal("did not roll back")
	}
	files, err := filepath.Glob(filepath.Join(dir, "backups", "*.db"))
	mustOK(t, err)
	if len(files) != 1 {
		t.Fatal(files)
	}
	restore := t.TempDir()
	mustOK(t, os.Rename(files[0], filepath.Join(restore, "codepaw.db")))
	recovered, err := testBoard(t, restore).WorkspaceChanges(0)
	mustOK(t, err)
	if recovered.State["test"] != "saved" {
		t.Fatal("incomplete backup")
	}
	if err = b.store.upgrade(nil); err == nil {
		t.Fatal("accepted a newer schema")
	}
}
func TestStoreConcurrentOpen(t *testing.T) {
	dir := t.TempDir()
	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() {
			s, err := openStore(dir)
			if err != nil {
				t.Error(err)
				return
			}
			defer s.db.Close()
			if err = s.write(func(tx *sql.Tx) error { return nil }); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
}
