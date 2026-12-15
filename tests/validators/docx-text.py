"""Text of a .docx as dumb extractors read it (used by tests/e2e.mjs): python3 -I docx-text.py file.docx → JSON
{ "python-docx": body text in document order (paragraphs, and table cells row by row, a merged cell once),
  "python-docx paragraphs": Document.paragraphs only (what the simplest scripts read; no table text),
  "docx2txt": docx2txt.process() (body, headers and footers), "headers": [...], "footers": [...] }.
A reader that is not installed is left out."""
import json, sys

out = {}
path = sys.argv[1]
try:
    import docx
    from docx.table import Table
    from docx.text.paragraph import Paragraph
    d = docx.Document(path)
    lines = []

    def walk(parent, container):
        for el in container.iterchildren():
            tag = el.tag.split('}')[1]
            if tag == 'p':
                lines.append(Paragraph(el, parent).text)
            elif tag == 'tbl':
                t = Table(el, parent)
                for row in t.rows:
                    seen = set()
                    for cell in row.cells:
                        if id(cell._tc) in seen:
                            continue
                        seen.add(id(cell._tc))
                        walk(cell, cell._tc)
            elif tag == 'sdt':
                content = el.find('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}sdtContent')
                if content is not None:
                    walk(parent, content)

    walk(d, d.element.body)
    out['python-docx'] = '\n'.join(lines)
    out['python-docx paragraphs'] = '\n'.join(p.text for p in d.paragraphs)
    out['headers'] = [p.text for s in d.sections for p in s.header.paragraphs if not s.header.is_linked_to_previous or s is d.sections[0]]
    out['footers'] = [p.text for s in d.sections for p in s.footer.paragraphs if not s.footer.is_linked_to_previous or s is d.sections[0]]
except ImportError:
    pass
try:
    import docx2txt
    out['docx2txt'] = docx2txt.process(path)
except ImportError:
    pass
print(json.dumps(out, ensure_ascii=False))
