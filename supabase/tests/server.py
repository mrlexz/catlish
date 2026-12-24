"""Stands in for Supabase on this computer: the real SQL on a throwaway Postgres
behind the few web addresses the app uses. The sign-in code is always 123456.

  python3 server.py [port]      then start a debug build of the app with
  CATLISH_CLOUD='{"url":"http://127.0.0.1:54399","key":"test"}'
"""
import json, os, secrets, shutil, signal, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

here, port = Path(__file__).parent, int(sys.argv[1]) if len(sys.argv) > 1 else 54399
os.environ["LC_ALL"] = "C"
bindir = os.environ.get("PG_BIN") or subprocess.check_output(["pg_config", "--bindir"], text=True).strip()
folder = tempfile.mkdtemp()
LIFE = int(os.environ.get("PASS_SECONDS", "3600"))
CLAIMS = '{"amr":[{"method":"otp","timestamp":1}]}'
passes, refreshes, codes, guard = {}, {}, set(), threading.Lock()


def run(tool, *args, **options):
    return subprocess.run([f"{bindir}/{tool}", *args], capture_output=True, text=True, **options)


def sql(text, user="", values={}):
    lines = [f"\\set {k} {quote(v)}" for k, v in values.items()]
    if user:
        lines += [f"set role authenticated; select set_config('request.jwt.claim.sub', '{user}', false), set_config('request.jwt.claims', '{CLAIMS}', false) \\g /dev/null"]
    done = run("psql", "-h", folder, "-U", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", input="\n".join([*lines, text]))
    return done.stdout.strip(), done.stderr.strip()


def quote(v):
    return "'" + v.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n") + "'"


def literal(v):
    if isinstance(v, str):
        return v
    if v and isinstance(v, list) and all(isinstance(x, str) for x in v):  # a text[], as PostgREST reads it
        return "{" + ",".join(json.dumps(x, ensure_ascii=False) for x in v) + "}"
    return json.dumps(v)


def session(user, email):
    with guard:
        token, refresh = secrets.token_hex(8), secrets.token_hex(8)
        passes[token], refreshes[refresh] = (user, time.time() + LIFE), (user, email)
    return {"access_token": token, "refresh_token": refresh, "expires_in": LIFE, "user": {"id": user, "email": email}}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def answer(self, status, body=None):
        data = b"" if body is None else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
        print(self.path, status, "" if status < 300 else body, flush=True)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        path = self.path.split("?")[0]
        if not self.headers.get("apikey"):
            return self.answer(401, {"message": "No API key found in request"})
        if path == "/auth/v1/otp":
            email = body["email"].lower()
            hook, _ = sql("select private.before_user_created(jsonb_build_object('user', jsonb_build_object('email', :'email')))", values={"email": email})
            if hook != "{}":
                return self.answer(403, {"code": 403, "msg": "not_allowed"})
            codes.add(email)
            return self.answer(200, {})
        if path == "/auth/v1/verify":
            email = body["email"].lower()
            if email not in codes or body["token"] != "123456":
                return self.answer(403, {"code": 403, "error_code": "otp_expired", "msg": "Token has expired or is invalid"})
            codes.discard(email)
            user, _ = sql("insert into auth.users (email, last_sign_in_at) values (:'email', now()) on conflict (email) do update set last_sign_in_at = now() returning id", values={"email": email})
            return self.answer(200, session(user, email))
        if path == "/auth/v1/token":
            with guard:
                known = refreshes.pop(body["refresh_token"], None)  # each works once
            return self.answer(200, session(*known)) if known else self.answer(400, {"error_code": "refresh_token_not_found"})
        user, until = passes.get(self.headers.get("Authorization", "").removeprefix("Bearer "), ("", 0))
        if time.time() > until:
            return self.answer(401, {"message": "JWT expired"})
        if path == "/auth/v1/logout":
            return self.answer(204)
        name = path.removeprefix("/rest/v1/rpc/")
        if not name.isidentifier() or not all(k.isidentifier() for k in body):
            return self.answer(404, {})
        values = {k: literal(v) for k, v in body.items() if v is not None}
        args = ", ".join(f"{k} => " + (f":'{k}'" if k in values else "null") for k in body)
        out, error = sql(f"select public.{name}({args})", user, values)
        if error:
            return self.answer(403 if "42501" in error else 400, {"message": error})
        self.answer(200, json.loads(out)) if out else self.answer(204)


signal.signal(signal.SIGTERM, signal.default_int_handler)  # stop cleanly when killed
try:
    run("initdb", "-D", f"{folder}/db", "-U", "postgres", "--auth", "trust", "--locale", "C", "-E", "UTF8", check=True)
    subprocess.run([f"{bindir}/pg_ctl", "-D", f"{folder}/db", "-o", f"-k {folder} -c listen_addresses=", "-l", f"{folder}/log", "-w", "start"], check=True, stdout=subprocess.DEVNULL)
    files = [here / "stub.sql", *sorted((here / "../migrations").glob("*.sql"))]
    _, error = sql("\n".join(f.read_text() for f in files) + """
        insert into private.allowed values ('company.test');
        insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'boss@company.test');
        insert into private.admins values ('00000000-0000-0000-0000-00000000000a');""")
    if error:
        sys.exit(error)
    print("ready", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
except KeyboardInterrupt:
    pass
finally:
    run("pg_ctl", "-D", f"{folder}/db", "-m", "immediate", "stop")
    shutil.rmtree(folder, ignore_errors=True)
