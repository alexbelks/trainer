import json
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

from wordfreq import top_n_list


NS = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def shared_strings(archive):
    root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
    return ["".join(node.itertext()) for node in root.findall("x:si", NS)]


def rows(archive, sheet_name, strings):
    root = ET.fromstring(archive.read(sheet_name))
    for row in root.findall(".//x:sheetData/x:row", NS):
        values = []
        for cell in row.findall("x:c", NS):
            value = cell.find("x:v", NS)
            text = "" if value is None else value.text or ""
            if cell.get("t") == "s" and text:
                text = strings[int(text)]
            values.append(text)
        yield values


source = Path(sys.argv[1])
destination = Path(sys.argv[2])
with zipfile.ZipFile(source) as archive:
    strings = shared_strings(archive)
    lemma_rows = list(rows(archive, "xl/worksheets/sheet2.xml", strings))[1:]
    form_rows = list(rows(archive, "xl/worksheets/sheet4.xml", strings))[1:]

lemmas = {row[1].strip().casefold() for row in lemma_rows if len(row) >= 2 and row[1].strip()}
form_candidates = defaultdict(list)
for row in form_rows:
    if len(row) < 6:
        continue
    lemma = row[1].strip().casefold()
    form = row[5].strip().casefold()
    if not lemma or not form or form == lemma:
        continue
    form_frequency = int(float(row[4])) if row[4] else 0
    form_candidates[form].append((form_frequency, lemma))

forms = {}
for form, candidates in form_candidates.items():
    # Prefer the productive base form even when the surface form can also be
    # used as a noun/adjective (talking -> talk, writing -> write).
    forms[form] = max(candidates)[1]

payload = {
    "source": "wordfreq 3.1.1 large + COCA wordForms",
    "wordCount": 100000,
    "words": top_n_list("en", 100000, wordlist="large", ascii_only=True),
    "lemmas": sorted(lemmas),
    "forms": dict(sorted(forms.items())),
}
destination.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"words={len(payload['words'])} lemmas={len(lemmas)} forms={len(forms)} bytes={destination.stat().st_size}")
