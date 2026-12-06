// Loom.exe: starts the bundled runtime with no console window and gets out of the way.
// Built by tools/package.mjs:  go build -ldflags "-H=windowsgui -s -w" -o Loom.exe ./launcher
package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func say(text string) {
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString("Loom")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x30)
}

func main() {
	exe, err := os.Executable()
	if err != nil {
		say("Loom could not work out where it is installed.")
		return
	}
	dir := filepath.Dir(exe)
	if _, err := os.Stat(filepath.Join(dir, "server.mjs")); err != nil {
		say("Loom's files are missing. Unzip the whole Loom folder first, then run Loom.exe from inside it.")
		return
	}
	node := filepath.Join(dir, "runtime", "node.exe")
	if _, err := os.Stat(node); err != nil {
		if p, e := exec.LookPath("node"); e == nil {
			node = p
		} else {
			say("Loom's runtime (runtime\\node.exe) is missing. Unzip the whole Loom folder and try again.")
			return
		}
	}
	cmd := exec.Command(node, "server.mjs", "--app")
	cmd.Dir = dir
	if log, err := os.Create(filepath.Join(dir, "loom.log")); err == nil {
		cmd.Stdout, cmd.Stderr = log, log
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
	if err := cmd.Start(); err != nil {
		say("Loom could not start: " + err.Error())
	}
}
