package main

import (
	"encoding/json"
	"flag"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

func main() {
	addr := flag.String("addr", envOr("ADDR", ":8080"), "HTTP 监听地址")
	staticDir := flag.String("static", envOr("STATIC_DIR", ""), "前端构建产物目录（留空则自动查找 frontend/dist）")
	flag.Parse()

	hub := NewHub()
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})
	mux.HandleFunc("/ws", hub.serveWS)

	// 托管前端构建产物：页面和 /ws 同源，浏览器就能用同源地址连回本服务，不必另挂反代
	dir := *staticDir
	if dir == "" {
		dir = findStaticDir()
	}
	if dir != "" {
		mux.Handle("/", http.FileServer(http.Dir(dir)))
		log.Printf("serving frontend from %s", dir)
	} else {
		log.Printf("frontend build not found (frontend/dist/index.html); only /ws and /healthz are served — run `npm run build` in frontend/ or pass -static")
	}

	server := &http.Server{
		Addr:              *addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("lobby server listening on %s (ws endpoint: /ws)", *addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

// findStaticDir 按常见启动位置查找前端构建产物目录。
func findStaticDir() string {
	for _, candidate := range []string{"frontend/dist", "../frontend/dist", "./dist"} {
		if info, err := os.Stat(filepath.Join(candidate, "index.html")); err == nil && !info.IsDir() {
			return candidate
		}
	}
	return ""
}
