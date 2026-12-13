package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

const jwtHeader = `{"alg":"HS256","typ":"JWT"}`

type Claims struct {
	Sub   string `json:"sub"`
	Email string `json:"email"`
	Name  string `json:"name"`
	Role  string `json:"role"`
	Typ   string `json:"typ"`
	Iat   int64  `json:"iat"`
	Exp   int64  `json:"exp"`
	Jti   string `json:"jti"`
}

type JWTManager struct {
	secret     []byte
	accessTTL  time.Duration
	refreshTTL time.Duration
}

func NewJWTManager(secret string, accessTTL, refreshTTL time.Duration) *JWTManager {
	return &JWTManager{secret: []byte(secret), accessTTL: accessTTL, refreshTTL: refreshTTL}
}

func newJTI() string {
	b := make([]byte, 12)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

func (m *JWTManager) sign(claims Claims) (string, error) {
	header := base64.RawURLEncoding.EncodeToString([]byte(jwtHeader))
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	body := header + "." + base64.RawURLEncoding.EncodeToString(payload)
	mac := hmac.New(sha256.New, m.secret)
	mac.Write([]byte(body))
	return body + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}

func (m *JWTManager) verify(token string) (*Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("malformed token")
	}
	body := parts[0] + "." + parts[1]
	mac := hmac.New(sha256.New, m.secret)
	mac.Write([]byte(body))
	expected := mac.Sum(nil)
	got, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, errors.New("malformed signature")
	}
	if subtle.ConstantTimeCompare(expected, got) != 1 {
		return nil, errors.New("invalid signature")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("malformed payload")
	}
	var claims Claims
	if err := json.Unmarshal(raw, &claims); err != nil {
		return nil, errors.New("invalid claims")
	}
	if time.Now().Unix() >= claims.Exp {
		return nil, errors.New("token expired")
	}
	return &claims, nil
}

func (m *JWTManager) issuePair(user User) (access string, refresh string, expiresIn int64, err error) {
	now := time.Now()
	accessClaims := Claims{
		Sub: user.ID, Email: user.Email, Name: user.Name, Role: user.Role,
		Typ: "access", Iat: now.Unix(), Exp: now.Add(m.accessTTL).Unix(), Jti: newJTI(),
	}
	refreshClaims := Claims{
		Sub: user.ID, Email: user.Email, Name: user.Name, Role: user.Role,
		Typ: "refresh", Iat: now.Unix(), Exp: now.Add(m.refreshTTL).Unix(), Jti: newJTI(),
	}
	access, err = m.sign(accessClaims)
	if err != nil {
		return "", "", 0, err
	}
	refresh, err = m.sign(refreshClaims)
	if err != nil {
		return "", "", 0, err
	}
	return access, refresh, int64(m.accessTTL.Seconds()), nil
}

// --- password hashing (PBKDF2-HMAC-SHA256, stdlib only) ---

func pbkdf2(password, salt []byte, iter, keyLen int) []byte {
	h := hmac.New(sha256.New, password)
	h.Write(salt)
	h.Write([]byte{0, 0, 0, 1})
	u := h.Sum(nil)
	out := make([]byte, len(u))
	copy(out, u)
	tmp := make([]byte, len(u))
	for i := 1; i < iter; i++ {
		h.Reset()
		h.Write(u)
		u = h.Sum(tmp[:0])
		for j := range out {
			out[j] ^= u[j]
		}
	}
	if keyLen > len(out) {
		return out
	}
	return out[:keyLen]
}

func hashPassword(password string) (saltHex string, hashHex string, err error) {
	salt := make([]byte, 16)
	if _, err = rand.Read(salt); err != nil {
		return "", "", err
	}
	hash := pbkdf2([]byte(password), salt, 120000, 32)
	return hex.EncodeToString(salt), hex.EncodeToString(hash), nil
}

func verifyPassword(password, saltHex, hashHex string) bool {
	salt, err := hex.DecodeString(saltHex)
	if err != nil {
		return false
	}
	want, err := hex.DecodeString(hashHex)
	if err != nil {
		return false
	}
	got := pbkdf2([]byte(password), salt, 120000, 32)
	return subtle.ConstantTimeCompare(got, want) == 1
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return ""
	}
	return hex.EncodeToString(b)
}
