package main

import (
	"encoding/json"
	"errors"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type User struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	Role      string    `json:"role"`
	Salt      string    `json:"salt"`
	Hash      string    `json:"hash"`
	CreatedAt time.Time `json:"createdAt"`
}

type UserStore struct {
	mu    sync.RWMutex
	path  string
	users []User
}

func LoadUsers(path, demoEmail, demoPassword string) (*UserStore, error) {
	s := &UserStore{path: path}
	raw, err := os.ReadFile(path)
	if err == nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, &s.users); err != nil {
			return nil, err
		}
	}
	if len(s.users) == 0 {
		salt, hash, err := hashPassword(demoPassword)
		if err != nil {
			return nil, err
		}
		s.users = []User{{
			ID:        "usr_" + randomHex(6),
			Email:     strings.ToLower(demoEmail),
			Name:      "Remember Binary",
			Role:      "admin",
			Salt:      salt,
			Hash:      hash,
			CreatedAt: time.Now().UTC(),
		}}
		if err := s.save(); err != nil {
			return nil, err
		}
		log.Printf("seeded operator account %s", demoEmail)
	}
	return s, nil
}

func (s *UserStore) save() error {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(s.users, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (s *UserStore) ByEmail(email string) (User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, u := range s.users {
		if strings.EqualFold(u.Email, email) {
			return u, true
		}
	}
	return User{}, false
}

func (s *UserStore) ByID(id string) (User, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, u := range s.users {
		if u.ID == id {
			return u, true
		}
	}
	return User{}, false
}

func (s *UserStore) ChangePassword(id, current, next string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.users {
		if s.users[i].ID != id {
			continue
		}
		if !verifyPassword(current, s.users[i].Salt, s.users[i].Hash) {
			return errors.New("current password is incorrect")
		}
		if len(next) < 8 {
			return errors.New("new password must be at least 8 characters")
		}
		salt, hash, err := hashPassword(next)
		if err != nil {
			return err
		}
		s.users[i].Salt = salt
		s.users[i].Hash = hash
		return s.saveLocked()
	}
	return errors.New("user not found")
}

func (s *UserStore) saveLocked() error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(s.users, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}
