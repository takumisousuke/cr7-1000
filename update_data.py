#!/usr/bin/env python3
"""Update data.json from Wikipedia's Ronaldo senior-goals list.

Stdlib only. Fetches the page wikitext via the MediaWiki API, parses the
goals table (handling rowspan carry-over for multi-goal matches), and
rewrites data.json only when the parsed list validates and is at least as
long as the existing one. On any failure data.json is left untouched and
the script exits nonzero.

Usage:
    python3 update_data.py [--dry-run] [--data PATH] [--wikitext-file PATH]
"""

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone

PAGE = "List_of_senior_career_goals_by_Cristiano_Ronaldo"
API_URL = (
    "https://en.wikipedia.org/w/api.php?action=parse&page="
    + urllib.parse.quote(PAGE)
    + "&prop=wikitext&format=json&formatversion=2"
)
COLUMNS = ["no", "date", "venue", "team", "opponent", "score", "result", "competition"]


class UpdateError(Exception):
    pass


def fetch_wikitext():
    req = urllib.request.Request(
        API_URL, headers={"User-Agent": "cr7-1000-site-updater/1.0 (personal tracker)"}
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = json.load(resp)
    except Exception as exc:  # network, HTTP, JSON
        raise UpdateError(f"fetch failed: {exc}") from exc
    try:
        return payload["parse"]["wikitext"]
    except (KeyError, TypeError) as exc:
        raise UpdateError("unexpected MediaWiki API response shape") from exc


def extract_goals_table(wikitext):
    marker = 'class="wikitable sortable'
    start = wikitext.find(marker)
    if start < 0:
        raise UpdateError("goals table not found in wikitext")
    end = wikitext.find("\n|}", start)
    if end < 0:
        raise UpdateError("goals table end not found in wikitext")
    return wikitext[start:end]


def split_cells(row):
    """Split one wikitext table row into raw cell strings.

    Cell boundaries are '||' or a newline starting with '|' / '!', but only
    at template/link depth zero (templates and links contain '|' too).
    """
    cells = []
    buf = []
    i = 0
    depth_t = 0  # {{ }}
    depth_l = 0  # [[ ]]
    text = row.strip("\n")
    while i < len(text):
        two = text[i:i + 2]
        if two == "{{":
            depth_t += 1
            buf.append(two); i += 2; continue
        if two == "}}" and depth_t:
            depth_t -= 1
            buf.append(two); i += 2; continue
        if two == "[[":
            depth_l += 1
            buf.append(two); i += 2; continue
        if two == "]]" and depth_l:
            depth_l -= 1
            buf.append(two); i += 2; continue
        if depth_t == 0 and depth_l == 0:
            if two == "||":
                cells.append("".join(buf)); buf = []; i += 2; continue
            if text[i] == "\n" and i + 1 < len(text) and text[i + 1] in "|!" \
                    and text[i + 2:i + 3] != "-":
                cells.append("".join(buf)); buf = []; i += 1; continue
        buf.append(text[i]); i += 1
    if "".join(buf).strip():
        cells.append("".join(buf))
    return [c.strip() for c in cells if c.strip()]


def parse_cell(raw):
    """Return (rowspan, is_gold, content) for one raw cell."""
    text = raw.strip()
    if text[:1] in "|!":
        text = text[1:].lstrip()
    rowspan = 1
    is_gold = False
    # Attribute part precedes the first depth-zero single '|' and contains
    # attribute syntax (rowspan=, style=, align=, scope=, class=).
    depth_t = depth_l = 0
    split_at = None
    for i, ch in enumerate(text):
        two = text[i:i + 2]
        if two == "{{":
            depth_t += 1
        elif two == "}}" and depth_t:
            depth_t -= 1
        elif two == "[[":
            depth_l += 1
        elif two == "]]" and depth_l:
            depth_l -= 1
        elif ch == "|" and depth_t == 0 and depth_l == 0:
            split_at = i
            break
    attrs = None
    if split_at is not None:
        candidate = text[:split_at]
        if re.search(r"(rowspan|colspan|style|align|scope|class)\s*=", candidate):
            attrs = candidate
            text = text[split_at + 1:]
    if attrs is None:
        # Cells after a '||' boundary may carry attributes with no '|'
        # separator, e.g. 'rowspan="2" align=center {{won|3-0}}'.
        m = re.match(
            r'((?:(?:rowspan|colspan|style|align|scope|class)\s*=\s*'
            r'(?:"[^"]*"|\'[^\']*\'|\S+)\s+)+)(.*)$',
            text, flags=re.S,
        )
        if m:
            attrs = m.group(1)
            text = m.group(2)
    if attrs:
        m = re.search(r'rowspan\s*=\s*"?(\d+)"?', attrs)
        if m:
            rowspan = int(m.group(1))
        is_gold = "FFD700" in attrs.upper()
    return rowspan, is_gold, text.strip()


FLAG_FB = {
    "AND": "Andorra", "ARG": "Argentina", "ARM": "Armenia", "AZE": "Azerbaijan",
    "BEL": "Belgium", "BIH": "Bosnia and Herzegovina", "CMR": "Cameroon",
    "CRO": "Croatia", "CYP": "Cyprus", "CZE": "Czech Republic", "DEN": "Denmark",
    "ECU": "Ecuador", "EGY": "Egypt", "ESP": "Spain", "EST": "Estonia",
    "FAR": "Faroe Islands", "FIN": "Finland", "FRA": "France",
    "FRO": "Faroe Islands", "GER": "Germany", "GHA": "Ghana", "GRE": "Greece",
    "HUN": "Hungary", "IRL": "Republic of Ireland", "IRN": "Iran",
    "ISL": "Iceland", "ISR": "Israel", "KAZ": "Kazakhstan", "KSA": "Saudi Arabia",
    "LAT": "Latvia", "LIE": "Liechtenstein", "LTU": "Lithuania", "LUX": "Luxembourg",
    "LVA": "Latvia", "MAR": "Morocco", "NED": "Netherlands", "NIR": "Northern Ireland",
    "NZL": "New Zealand", "PAN": "Panama", "POL": "Poland", "POR": "Portugal",
    "PRK": "North Korea", "QAT": "Qatar", "RUS": "Russia", "SCO": "Scotland",
    "SRB": "Serbia", "SUI": "Switzerland", "SVK": "Slovakia", "SWE": "Sweden",
    "UKR": "Ukraine", "UZB": "Uzbekistan", "WAL": "Wales",
}


def clean_wikitext(text):
    # National-team cells are only a flag template: {{#invoke:flag|fb|POR}}
    text = re.sub(
        r"\{\{#invoke:flag\|fb\|([A-Z]+)\}\}",
        lambda m: FLAG_FB.get(m.group(1), m.group(1)),
        text,
    )
    # Result templates: {{won|3–0}} / {{draw|1–1}} / {{lost|0–2}} etc.
    text = re.sub(r"\{\{(?:won|draw|lost|win|loss|pending)\|([^}]*)\}\}", r"\1", text, flags=re.I)
    text = re.sub(r"\{\{pso\|([^}]*)\}\}", r"(\1 p)", text, flags=re.I)
    text = re.sub(r"\{\{aet\}\}", "(a.e.t.)", text, flags=re.I)
    # Flag icons and other templates: drop entirely.
    text = re.sub(r"\{\{[^{}]*\}\}", "", text)
    text = re.sub(r"\{\{.*?\}\}", "", text, flags=re.S)
    # Links: [[target|label]] -> label, [[target]] -> target.
    text = re.sub(r"\[\[[^\]|]*\|([^\]]*)\]\]", r"\1", text)
    text = re.sub(r"\[\[([^\]]*)\]\]", r"\1", text)
    # References, html tags, bold/italic markers.
    text = re.sub(r"<ref[^>]*/>", "", text)
    text = re.sub(r"<ref[^>]*>.*?</ref>", "", text, flags=re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    text = text.replace("'''", "").replace("''", "")
    text = text.replace("&nbsp;", " ").replace("&amp;", "&")
    return re.sub(r"\s+", " ", text).strip()


def parse_goals(wikitext):
    table = extract_goals_table(wikitext)
    rows = re.split(r"\n\|-[^\n]*\n", table)
    goals = []
    pending = {}  # column index -> [rows_remaining_after_current, cell_tuple]
    for row in rows:
        if 'scope="col"' in row or "All senior career goals" in row:
            continue
        raw_cells = split_cells(row)
        if not raw_cells:
            continue
        cells = [parse_cell(c) for c in raw_cells]
        filled = []
        idx = 0
        for col in range(len(COLUMNS)):
            if col in pending and pending[col][0] > 0:
                filled.append(pending[col][1])
                pending[col][0] -= 1
                if pending[col][0] == 0:
                    del pending[col]
            else:
                if idx >= len(cells):
                    raise UpdateError(
                        f"row {len(goals) + 1}: expected {len(COLUMNS)} columns, "
                        f"ran out of cells (got {len(cells)} new cells)"
                    )
                cell = cells[idx]
                idx += 1
                filled.append(cell)
                if cell[0] > 1:
                    pending[col] = [cell[0] - 1, cell]
        values = [clean_wikitext(c[2]) for c in filled]
        record = dict(zip(COLUMNS, values))
        try:
            record["no"] = int(record["no"])
        except ValueError as exc:
            raise UpdateError(f"non-numeric goal number: {record['no']!r}") from exc
        try:
            parsed_date = datetime.strptime(record["date"], "%d %B %Y").date()
        except ValueError as exc:
            raise UpdateError(f"goal {record['no']}: unparseable date {record['date']!r}") from exc
        record["date"] = parsed_date.isoformat()
        record["isFinal"] = any(c[1] for c in filled)
        goals.append(record)
    validate(goals)
    return goals


def validate(goals):
    if not goals:
        raise UpdateError("parsed zero goals")
    for i, g in enumerate(goals, start=1):
        if g["no"] != i:
            raise UpdateError(f"numbering broken: expected {i}, got {g['no']}")
        for field in ("venue", "team", "opponent", "score", "result", "competition"):
            if not g[field]:
                raise UpdateError(f"goal {i}: empty {field}")
        if not re.search(r"\d", g["score"]) or not re.search(r"\d", g["result"]):
            raise UpdateError(f"goal {i}: score/result without digits")


def main(argv=None):
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true",
                    help="fetch and parse, report result, write nothing")
    ap.add_argument("--data", default=os.path.join(here, "data.json"),
                    help="path to data.json (default: alongside this script)")
    ap.add_argument("--wikitext-file",
                    help="parse wikitext from a local file instead of fetching (testing)")
    args = ap.parse_args(argv)

    try:
        with open(args.data, encoding="utf-8") as fh:
            existing = json.load(fh)
        existing_goals = existing.get("goals", [])

        if args.wikitext_file:
            with open(args.wikitext_file, encoding="utf-8") as fh:
                wikitext = fh.read()
        else:
            wikitext = fetch_wikitext()
        goals = parse_goals(wikitext)

        if len(goals) < len(existing_goals):
            raise UpdateError(
                f"parsed {len(goals)} goals but existing data has "
                f"{len(existing_goals)}; refusing to shrink"
            )

        today = date.today().isoformat()
        fixtures = [f for f in existing.get("fixtures", [])
                    if str(f.get("date", "")) >= today]

        last = goals[-1]
        print(f"parsed {len(goals)} goals; latest #{last['no']} "
              f"{last['date']} vs {last['opponent']} ({last['competition']})")
        print(f"existing {len(existing_goals)} goals; fixtures kept {len(fixtures)}")

        if args.dry_run:
            print("dry-run: data.json not modified")
            return 0

        if goals == existing_goals and fixtures == existing.get("fixtures", []):
            print("no change; data.json left as is")
            return 0

        updated = dict(existing)
        updated["goals"] = goals
        updated["fixtures"] = fixtures
        updated["updatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        updated["source"] = "Wikipedia: List of senior career goals by Cristiano Ronaldo"

        tmp_path = args.data + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as fh:
            json.dump(updated, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        os.replace(tmp_path, args.data)
        print(f"wrote {args.data}: {len(goals)} goals")
        return 0
    except UpdateError as exc:
        print(f"ERROR: {exc}; data.json untouched", file=sys.stderr)
        return 1
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: {exc}; data.json untouched", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
