"""Reads an HTML document on standard input and writes it as a PDF to standard output.

The document is built by lib/pdf from the text of an audit of someone else's website, so it is
treated as hostile: scripts are off, the browser is offline and every request is refused. Fonts and
images travel inside the document as data addresses. Needs Playwright with Chromium, which
skills/cro/scripts/doctor.py installs.
"""
import sys

from playwright.sync_api import sync_playwright


def main():
    document = sys.stdin.buffer.read().decode("utf-8", errors="replace")
    with sync_playwright() as playwright:
        # No proxy is configured, and no host name resolves.
        browser = playwright.chromium.launch(headless=True, args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        try:
            context = browser.new_context(
                java_script_enabled=False, offline=True, service_workers="block", accept_downloads=False
            )
            context.route("**/*", lambda route: route.abort())
            page = context.new_page()
            page.set_content(document, wait_until="load", timeout=30_000)
            pdf = page.pdf(prefer_css_page_size=True, print_background=True, tagged=True, outline=True)
        finally:
            browser.close()
    sys.stdout.buffer.write(pdf)


if __name__ == "__main__":
    main()
