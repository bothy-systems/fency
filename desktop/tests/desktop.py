"""Drive the shipping GTK webview over W3C WebDriver, using a disposable profile."""

import json
import os
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def wait_for(description, probe, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = probe()
        if value:
            return value
        time.sleep(0.1)
    raise TimeoutError(description)


def request(path, body=None, method=None):
    req = Request(
        "http://127.0.0.1:4444" + path,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method=method,
    )
    try:
        with urlopen(req, timeout=30) as response:
            return json.load(response)["value"]
    except HTTPError as exc:
        raise RuntimeError(exc.read().decode()) from exc


def listening():
    try:
        return request("/status")["ready"]
    except URLError:
        return False


class Desktop:
    def __init__(self, binary):
        self.binary = binary

    def __enter__(self):
        self.driver = subprocess.Popen(
            ["WebKitWebDriver", "--port=4444"],
            env={**os.environ, "TAURI_WEBVIEW_AUTOMATION": "true"},
            start_new_session=True,
        )
        try:
            wait_for("WebKitWebDriver", listening)
            options = {"webkitgtk:browserOptions": {"binary": self.binary, "args": []}}
            session = request("/session", {"capabilities": {"alwaysMatch": options}})
            self.path = "/session/" + session["sessionId"]
            wait_for(
                "Fency organizer",
                lambda: self.js('return !!window.__TAURI__ && !!document.querySelector("main")'),
            )
            return self
        except BaseException:
            self.stop()
            raise

    def stop(self):
        try:
            os.killpg(self.driver.pid, 15)
        except ProcessLookupError:
            pass
        self.driver.wait(timeout=5)

    def __exit__(self, kind, *_):
        try:
            if kind:
                print(self.js("return [location.pathname,document.body.innerText.slice(0,1800)]"))
            request(self.path, method="DELETE")
        finally:
            self.stop()

    def js(self, script, *args):
        return request(self.path + "/execute/sync", {"script": script, "args": args})

    def invoke(self, command, **args):
        result = request(
            self.path + "/execute/async",
            {
                "script": """
                const [cmd, params, done] = arguments;
                window.__TAURI__.core.invoke(cmd, params).then(
                    value => done({value}), error => done({error:String(error)}));
            """,
                "args": [command, args],
            },
        )
        if "error" in result:
            raise RuntimeError(f"{command}: {result['error']}")
        return result.get("value")

    def click(self, name, selector="main a, main button"):
        wait_for(
            name,
            lambda: self.js(
                """
            const [name, selector] = arguments;
            const link = [...document.querySelectorAll(selector)].find(el =>
                el.getClientRects().length && !el.disabled && el.innerText.trim() === name);
            if (!link) return false;
            link.click();
            return true;
        """,
                name,
                selector,
            ),
        )

    def set_field(self, region, label, value):
        wait_for(
            f"{label} in {region}",
            lambda: self.js(
                """
            const [region, label, value] = arguments;
            const section = [...document.querySelectorAll('main section')].find(el =>
                el.getAttribute('aria-label') === region);
            if (!section) return false;
            const field = [...section.querySelectorAll('input')].find(input =>
                input.getAttribute('aria-label') === label ||
                [...input.labels].some(el => el.textContent.trim() === label));
            if (!field) return false;
            const details = field.closest('details');
            if (details && !details.open) details.querySelector('summary').click();
            field.focus();
            field.value = value;
            field.dispatchEvent(new Event('input', {bubbles:true}));
            field.dispatchEvent(new Event('change', {bubbles:true}));
            field.blur();
            return true;
        """,
                region,
                label,
                value,
            ),
        )

    def round_complete(self, name):
        wait_for(
            f"Completed {name}",
            lambda: self.js(
                """
            const bar = [...document.querySelectorAll('progress')].find(
                el => el.getAttribute('aria-label') === arguments[0]);
            return bar && bar.value === bar.max;
        """,
                name,
            ),
        )
