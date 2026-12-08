package app

import (
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"
)

const (
	apiKeyPrefix    = "mcrk_"
	apiKeyMaxActive = 20
	apiKeyNameMax   = 64
)

type apiKey struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Prefix     string   `json:"prefix"`
	Scope      string   `json:"scope"`
	Scopes     []string `json:"scopes"`
	CreatedAt  int64    `json:"createdAt"`
	LastUsedAt int64    `json:"lastUsedAt"`
	RevokedAt  int64    `json:"revokedAt"`
	Token      string   `json:"token,omitempty"`
}

func (a *App) registerAPIKeyRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/keys", a.apiListKeys)
	mux.HandleFunc("POST /api/keys", a.apiCreateKey)
	mux.HandleFunc("POST /api/keys/{id}/revoke", a.apiRevokeKey)
}

func apiKeyScopes(scope string) []string {
	if scope == "write" {
		return []string{scopeRead, scopeWrite}
	}
	return []string{scopeRead}
}

func (a *App) apiListKeys(w http.ResponseWriter, r *http.Request) {
	sc := a.apiSession(w, r)
	if sc == nil {
		return
	}
	rows, err := a.store.DB.Query(
		`SELECT id, name, token_prefix, scope, created_at, COALESCE(last_used_at, 0), COALESCE(revoked_at, 0)
		   FROM api_keys WHERE user_id = ? ORDER BY created_at DESC`, sc.User.ID)
	if err != nil {
		apiError(w, 500, "database_error")
		return
	}
	defer rows.Close()
	out := make([]apiKey, 0)
	for rows.Next() {
		var k apiKey
		if rows.Scan(&k.ID, &k.Name, &k.Prefix, &k.Scope, &k.CreatedAt, &k.LastUsedAt, &k.RevokedAt) != nil {
			continue
		}
		k.Scopes = apiKeyScopes(k.Scope)
		out = append(out, k)
	}
	writeJSON(w, 200, map[string]any{"keys": out})
}

func (a *App) apiCreateKey(w http.ResponseWriter, r *http.Request) {
	sc := a.apiSession(w, r)
	if sc == nil {
		return
	}
	if !a.apiCSRF(r, sc) {
		apiError(w, http.StatusForbidden, "csrf")
		return
	}
	if !a.keyLimiter.Allow(a.clientIP(r)) {
		apiError(w, http.StatusTooManyRequests, "too_many_requests")
		return
	}
	var body struct {
		Name  string `json:"name"`
		Scope string `json:"scope"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
		apiError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" || utf8.RuneCountInString(name) > apiKeyNameMax {
		apiError(w, http.StatusBadRequest, "invalid_name")
		return
	}
	scope := strings.TrimSpace(body.Scope)
	if scope == "" {
		scope = "read"
	}
	if scope != "read" && scope != "write" {
		apiError(w, http.StatusBadRequest, "invalid_scope")
		return
	}
	var active int
	if err := a.store.DB.QueryRow(
		`SELECT COUNT(*) FROM api_keys WHERE user_id = ? AND revoked_at IS NULL`, sc.User.ID).Scan(&active); err != nil {
		apiError(w, 500, "database_error")
		return
	}
	if active >= apiKeyMaxActive {
		apiError(w, http.StatusConflict, "too_many_keys")
		return
	}
	token := randomToken(apiKeyPrefix)
	prefix := token[:len(apiKeyPrefix)+12]
	id := "ak_" + randomHex(16)
	now := nowUnix()
	if _, err := a.store.DB.Exec(
		`INSERT INTO api_keys (id, user_id, name, token_hash, token_prefix, scope, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id, sc.User.ID, name, hashToken(token), prefix, scope, now); err != nil {
		apiError(w, 500, "database_error")
		return
	}
	writeJSON(w, 200, apiKey{
		ID:        id,
		Name:      name,
		Prefix:    prefix,
		Scope:     scope,
		Scopes:    apiKeyScopes(scope),
		CreatedAt: now,
		Token:     token,
	})
}

func (a *App) apiRevokeKey(w http.ResponseWriter, r *http.Request) {
	sc := a.apiSession(w, r)
	if sc == nil {
		return
	}
	if !a.apiCSRF(r, sc) {
		apiError(w, http.StatusForbidden, "csrf")
		return
	}
	res, err := a.store.DB.Exec(
		`UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
		nowUnix(), r.PathValue("id"), sc.User.ID)
	if err != nil {
		apiError(w, 500, "database_error")
		return
	}
	n, _ := res.RowsAffected()
	if n != 1 {
		apiError(w, http.StatusNotFound, "not_found")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// verifyAPIKey authenticates a long-lived bearer key on /mcp. Keys are bound to
// this relay and to the owning account's devices; they never reach the OAuth
// endpoints.
func (a *App) verifyAPIKey(raw string) (*VerifiedToken, bool) {
	if !strings.HasPrefix(raw, apiKeyPrefix) {
		return nil, false
	}
	var id, userID, scope, status string
	var revokedAt sql.NullInt64
	err := a.store.DB.QueryRow(
		`SELECT k.id, k.user_id, k.scope, k.revoked_at, u.status
		   FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.token_hash = ?`, hashToken(raw)).
		Scan(&id, &userID, &scope, &revokedAt, &status)
	if err != nil || revokedAt.Valid || status != "active" {
		return nil, false
	}
	_, _ = a.store.DB.Exec(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`, nowUnix(), id)
	return &VerifiedToken{
		UserID:   userID,
		ClientID: "api-key:" + id,
		Scopes:   apiKeyScopes(scope),
		Audience: a.cfg.Resource,
	}, true
}
