package main

import (
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os/exec"
	"runtime"
	"time"
)

//go:embed all:web
var embeddedWeb embed.FS

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}

func main() {
	portFlag := flag.Int("port", 0, "TCP port to listen on (0 = automatic free port)")
	noBrowser := flag.Bool("no-browser", false, "Do not open browser automatically")
	flag.Parse()

	sub, err := fs.Sub(embeddedWeb, "web")
	if err != nil {
		log.Fatalf("embedded web assets missing: %v", err)
	}

	addr := fmt.Sprintf("127.0.0.1:%d", *portFlag)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatalf("failed to bind %s: %v", addr, err)
	}

	actualAddr := ln.Addr().String()
	url := "http://" + actualAddr

	fileServer := http.FileServer(http.FS(sub))
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		// Serve static file if present, otherwise SPA fallback to index.html
		path := r.URL.Path
		if len(path) > 0 && path[0] == '/' {
			path = path[1:]
		}
		if path == "" {
			path = "index.html"
		}
		if _, statErr := fs.Stat(sub, path); statErr != nil {
			r.URL.Path = "/"
		}
		fileServer.ServeHTTP(w, r)
	})

	fmt.Println("================================================")
	fmt.Println("  Double Generator (Portable Offline Server)")
	fmt.Printf("  URL: %s\n", url)
	fmt.Println("  Zavrenim tohoto okna server ukoncis (Ctrl+C).")
	fmt.Println("================================================")

	if !*noBrowser {
		go func() {
			time.Sleep(350 * time.Millisecond)
			openBrowser(url)
		}()
	}

	if err := http.Serve(ln, mux); err != nil {
		log.Fatal(err)
	}
}
