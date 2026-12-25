"""Build the Pages artifact and check it without contacting any third parties.

Run from the project root with python tests/build_site.py after installing
Playwright and Chromium as shown in .github/workflows/static.yml.
"""
import csv
import json
import re
import shutil
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

OUTPUT = Path("_site")
BASE = "https://site.test/"
INVITE = "https://discord.gg/nZwpEP78SG"
PAGES = ("index.html", "about.html", "schedule.html", "transparency.html")
ASSETS = ("style.css", "script.js", "favicon.svg", "shridhuu.jpg", "data/transactions.json", "data/schedule.json")


def check_schedule():
    shows = json.loads(Path("data/schedule.json").read_text(encoding="utf8"))
    days = "monday tuesday wednesday thursday friday saturday sunday nonweekly".split()
    assert isinstance(shows, list)
    assert len({show["id"] for show in shows}) == len(shows), "Duplicate schedule IDs"
    for show in shows:
        assert show["show"].strip() and show["day"] in days, show
        slot = show.get("releaseTimeUTC")
        if show["status"] == "completed":
            assert not slot and "Weekly" not in show.get("tags", []), show
        if slot or (show["day"] != "nonweekly" and show["status"] == "ongoing"):
            assert re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", slot or ""), show


def serve_asset(route):
    # Render local files only. Remote scripts must never modify the published HTML.
    url = route.request.url
    name = url.removeprefix(BASE).partition("?")[0]
    if url.startswith(BASE) and name in PAGES + ASSETS:
        route.fulfill(path=OUTPUT / name)
    else:
        route.abort()


def snapshot(page, name):
    page.wait_for_selector('#ledgerStatus[data-ready="true"]')
    page.evaluate("""date => {
        const status = document.querySelector('#ledgerStatus');
        delete status.dataset.ready;
        status.dataset.snapshot = date;
        status.textContent = 'Snapshot from ' + date;
        document.querySelectorAll('.export-btn').forEach(b => b.disabled = true);
    }""", datetime.now(timezone.utc).strftime("%Y-%m-%d UTC"))
    # Preserve the original head, scripts and header. Only pre-render the main region.
    source = (OUTPUT / name).read_text(encoding="utf8")
    start = source.index('<main ')
    end = source.index('</main>', start) + len('</main>')
    rendered = page.locator("main").evaluate("el => el.outerHTML")
    (OUTPUT / name).write_text(source[:start] + rendered + source[end:], encoding="utf8")


def build_and_check(page):
    ids = {}
    internal = []
    for name in PAGES:
        page.goto(BASE + name)
        if name in ("index.html", "transparency.html"):
            snapshot(page, name)
        ids[name] = page.locator("[id]").evaluate_all("els => els.map(el => el.id)")
        assert len(ids[name]) == len(set(ids[name])), f"Duplicate ID on {name}"
        assert page.locator(".nav-link-ext").get_attribute("href") == INVITE
        for href in page.locator("a").evaluate_all("a => a.map(el => el.getAttribute('href'))"):
            dest = urlsplit(href)
            if dest.netloc:
                if dest.hostname in ("discord.gg", "discord.com"):
                    assert href == INVITE, href
            else:
                internal.append((dest.path or name, dest.fragment))
        if name == "index.html":
            page.click('.payment-links a[href="#gift-cards"]')
            summary = page.locator("#gift-cards summary")
            stores = page.locator("#gift-cards .gift-stores a")
            warning = page.locator("#gift-cards .gift-region")
            assert warning.is_visible() and "Global or India" in warning.inner_text()
            assert stores.first.is_visible()
            assert stores.evaluate_all("links => links.map(link => link.href)") == [
                "https://tokenstore.io/ww/en/binance/binance-usdt-gift-card-675",
                "https://baxity.com/item/binance-20usdt",
                "https://ar-pay.com/en/binance",
                "https://arabgiftcard.com/",
                "https://www.g2a.com/best-deals/binance-gift-cards",
                "https://coinsmarket-lb.com/",
                "https://egycards.com/shop/categories/payment-cards",
                "https://fleximart.ae/product-category/binance/",
                "https://giftycode.com/product-category/wallets/binance-usdt/",
                "https://moogold.com/product/binance-gift-card/",
                "https://c-trx.com/",
                "https://www.binance.com/en/gift-card/merchant",
            ]
            prices = page.locator(".gift-prices span").all_text_contents()
            amounts = [float(price.split("$")[-1]) for price in prices]
            assert amounts and amounts == sorted(amounts)
            assert page.locator("#gift-cards .gift-delivery a").get_attribute("href") == INVITE
            summary.press("Enter")
            assert stores.first.is_hidden()
            summary.click()
            assert stores.first.is_visible()
            rows = page.locator(".donate-row-wrapper:has(.btn-qr)")
            assert rows.count() == 6
            for row in rows.all():
                value = row.locator(".btn-copy").get_attribute("data-copy")
                address = row.locator(".row-address-btn")
                assert address.text_content().strip() == address.get_attribute("data-copy") == value
                assert value in row.locator(".qr-address-label").text_content()
                qr = row.locator(".btn-qr")
                expected = "https://app.binance.com/uni-qr/RxepWfWn" if qr.get_attribute("aria-controls") == "qr-binance" else value
                assert qr.get_attribute("data-qr-address") == expected
    for name, fragment in internal:
        assert name in ids and (not fragment or fragment in ids[name]), (name, fragment)


def check_failures(page):
    page.add_init_script("""Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Storage blocked', 'SecurityError'); }
    });""")
    page.goto(BASE + "index.html")
    page.wait_for_selector('#ledgerStatus[data-ready="true"]')
    page.evaluate("""() => {
        Object.defineProperty(navigator, 'clipboard', {value: {writeText: () => Promise.reject()}});
        document.execCommand = () => false;
    }""")
    button = page.locator(".btn-copy").first
    button.click()
    assert page.locator(".manual-copy textarea").input_value() == button.get_attribute("data-copy")
    assert "failed" in page.inner_text("#toast")

    pending = []
    page.route("**/transactions.json", lambda route: pending.append(route), times=1)
    with page.expect_request("**/transactions.json"):
        page.goto(BASE + "transparency.html", wait_until="domcontentloaded")
    assert page.locator(".export-btn:enabled").count() == 0
    pending[0].fulfill(status=503)
    page.wait_for_selector("#retryLedger")
    assert "snapshot" in page.inner_text("#ledgerStatus").lower()
    assert page.locator(".export-btn:enabled").count() == 0
    page.click("#retryLedger")
    page.wait_for_selector('#ledgerStatus[data-ready="true"]')
    rows = page.locator(".tx-row").count()
    assert rows == len(json.loads(Path("data/transactions.json").read_text(encoding="utf8"))["transactions"])
    if rows:
        with page.expect_download() as download:
            page.click('[data-export-year="all"][data-export-format="csv"]')
        with download.value.path().open(encoding="utf8", newline="") as stream:
            assert len(list(csv.DictReader(stream))) == rows

    page.route("**/schedule.json", lambda r: r.fulfill(status=503), times=1)
    page.goto(BASE + "schedule.html")
    page.click("#retryScheduleBtn")
    page.wait_for_selector(".schedule-card, .schedule-empty")
    if page.locator(".day-tab-btn").count():
        page.locator(".day-tab-btn.active").focus()
        page.keyboard.press("End")
        assert page.locator("#tab-all").get_attribute("aria-selected") == "true"
        shows = json.loads((OUTPUT / "data/schedule.json").read_text(encoding="utf8"))
        finished = page.locator(".schedule-card.completed")
        assert finished.count() == sum(show["status"] == "completed" for show in shows)
        assert finished.locator(".schedule-time-box, [data-target-timestamp]").count() == 0


if __name__ == "__main__":
    check_schedule()
    (OUTPUT / "data").mkdir(parents=True, exist_ok=True)
    for filename in ASSETS:
        shutil.copyfile(filename, OUTPUT / filename)
    # Give each stylesheet revision a fresh URL for returning visitors.
    version = sha256((OUTPUT / "style.css").read_bytes()).hexdigest()[:12]
    for filename in PAGES:
        html = Path(filename).read_text(encoding="utf8")
        html = html.replace('href="style.css"', f'href="style.css?v={version}"')
        (OUTPUT / filename).write_text(html, encoding="utf8")
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
        page.set_default_timeout(8000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", serve_asset)
        build_and_check(page)
        check_failures(page)
        assert not errors, errors
        browser.close()
    print("Site checks passed. Pages artifact ready in _site.")
