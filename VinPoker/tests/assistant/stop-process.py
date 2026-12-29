"""Exercise Windows console shutdown in a dedicated hidden console."""
import os
from pathlib import Path
import signal
import subprocess as sp
import sys
import threading

if sys.platform != "win32":
    raise SystemExit("Windows only")
root = Path(__file__).resolve().parents[2]
if len(sys.argv) == 2:
    startup = sp.STARTUPINFO()
    startup.dwFlags |= sp.STARTF_USESHOWWINDOW
    startup.wShowWindow = sp.SW_HIDE
    result = sp.run([sys.executable, "-B", __file__, sys.argv[1], "isolated"],
                    startupinfo=startup, creationflags=sp.CREATE_NEW_CONSOLE,
                    capture_output=True, timeout=45, text=True)
    print(result.stdout, result.stderr)
    sys.exit(result.returncode)

for lane in ("customer", "owner"):
    env = {k: os.environ[k] for k in ("SystemRoot", "TEMP", "TMP", "DENO_DIR")}
    for prefix, bot_id in (("VP_CUSTOMER_", "12"), ("VP_OWNER_", "15")):
        env.update({prefix+"ENABLED":"true", prefix+"BOT_ID":bot_id,
                    prefix+"WEBHOOK_SECRET":"fixture", prefix+"BOT_TOKEN":"fixture",
                    prefix+"CLUB":"92000000-0000-4000-8000-000000000001"})
    env.update(VP_STOP_FIXTURE=lane, SUPABASE_URL="https://fixture.invalid",
               SUPABASE_SERVICE_ROLE_KEY="fixture")
    if "VP_STOP_LOCAL_TOKEN" in os.environ:
        env["VP_STOP_POSTGREST"] = "1"
        env["SUPABASE_SERVICE_ROLE_KEY"] = os.environ["VP_STOP_LOCAL_TOKEN"]
    cmd = [sys.argv[1], "run", "--allow-env", "--allow-net=127.0.0.1", "--unstable-cron",
           "--cached-only", "--frozen", "--preload=../../../tests/assistant/stop-preload.js",
           lane+"Main.ts"]
    with sp.Popen(cmd, cwd=root/"supabase/functions/telegram-player-assistant", env=env,
                  creationflags=sp.CREATE_NEW_PROCESS_GROUP, stdin=sp.DEVNULL, stdout=sp.PIPE,
                  stderr=sp.STDOUT, text=True, encoding="utf8", errors="replace") as proc:
        timer = threading.Timer(15, proc.kill)
        timer.start()
        try:
            lines = []
            for line in proc.stdout:
                if line.strip() == "Listening on http://127.0.0.1:8091/" and lane == "owner":
                    continue
                if line.strip() == "Listening on http://127.0.0.1:8090/" and lane == "customer":
                    continue
                lines.append(line.strip())
                if line.strip() == "READY" and lines.count("READY") == 1:
                    proc.send_signal(signal.CTRL_BREAK_EVENT)
            if proc.wait() or lines != ["READY", "BREAK", "DRAINED"]:
                raise RuntimeError((lane, proc.returncode, lines[:8]))
            print("PASS", lane, "CTRL_BREAK_EVENT, receipt drain, exit 0")
        finally:
            timer.cancel()
            if proc.poll() is None:
                proc.kill()
