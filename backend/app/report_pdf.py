from functools import partial
from io import BytesIO
from itertools import groupby
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase.pdfmetrics import registerFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Flowable, KeepTogether, LongTable, Paragraph, SimpleDocTemplate, TableStyle

from app.assessment_comparisons import AssessmentComparison, comparison_sections
from app.assessment_reports import AssessmentReport, ReportSection

TITLE = "Posture Assessment Report"
INK = HexColor("#182820")
GREEN = HexColor("#235a41")
MUTED = HexColor("#466055")
RULE = HexColor("#c6d7cd")
FONT_ROOT = Path(__file__).with_name("assets") / "report-fonts"
TEXT_FONT = TTFont("ReportSans", str(FONT_ROOT / "NotoSans-Regular.ttf"))
DEVANAGARI_FONT = TTFont("ReportDevanagari", str(FONT_ROOT / "NotoSansDevanagari-Regular.ttf"))
registerFont(TEXT_FONT)
registerFont(DEVANAGARI_FONT)

BODY = ParagraphStyle("Body", fontName=TEXT_FONT.fontName, fontSize=9.5, leading=14,
                      textColor=INK, spaceAfter=4)
SHAPED_BODY = ParagraphStyle("Shaped body", parent=BODY, shaping=True)
LABEL = ParagraphStyle("Label", parent=BODY, fontName="Helvetica-Bold", textColor=MUTED, spaceAfter=0,
                       keepWithNext=True)
TITLE_STYLE = ParagraphStyle("Title", parent=BODY, fontName="Helvetica-Bold", fontSize=23, leading=27, spaceAfter=14)
SECTION = ParagraphStyle("Section", parent=LABEL, fontSize=13, leading=18, textColor=GREEN,
                         spaceBefore=12, spaceAfter=5)
GROUP = ParagraphStyle("Group", parent=LABEL, fontSize=10, spaceBefore=7, spaceAfter=4)


class UnsupportedReportText(ValueError):
    pass


def body_font(character: str) -> str:
    if character in ("\u200c", "\u200d"):
        return DEVANAGARI_FONT.fontName
    if character.isspace() or ord(character) in TEXT_FONT.face.charToGlyph:
        return TEXT_FONT.fontName
    if ord(character) in DEVANAGARI_FONT.face.charToGlyph:
        return DEVANAGARI_FONT.fontName
    raise UnsupportedReportText


def paragraph(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(text).replace("\n", "<br/>"), style)


def value_paragraph(text: str, label: str | None = None) -> Paragraph:
    parts = []
    if label:
        parts.append(f'<font name="Helvetica-Bold">{escape(label)}</font> - ')
    requires_shaping = False
    for font, characters in groupby(text, key=body_font):
        requires_shaping = requires_shaping or font == DEVANAGARI_FONT.fontName
        value = escape("".join(characters)).replace("\n", "<br/>")
        parts.append(f'<font name="{font}">{value}</font>')
    return Paragraph("".join(parts), SHAPED_BODY if requires_shaping else BODY)


def section_content(section: ReportSection, *, nested: bool = False):
    yield paragraph(section.title, GROUP if nested else SECTION)
    if section.message:
        yield value_paragraph(section.message)
    for item in section.fields:
        yield value_paragraph(item.value, item.label)
    for group in section.groups:
        yield KeepTogether(list(section_content(group, nested=True)))


def page_marks(canvas, document, *, title: str):
    width, height = A4
    canvas.setStrokeColor(RULE)
    canvas.line(document.leftMargin, 16 * mm, width - document.rightMargin, 16 * mm)
    canvas.line(document.leftMargin, height - 16 * mm, width - document.rightMargin, height - 16 * mm)
    canvas.setFillColor(GREEN)
    canvas.setFont("Helvetica-Bold", 9)
    canvas.drawString(document.leftMargin, height - 13 * mm, "PHYSIO AI")
    canvas.setFillColor(MUTED)
    canvas.setFont("Helvetica", 8)
    canvas.drawString(document.leftMargin, 11 * mm, title)
    canvas.drawRightString(width - document.rightMargin, 11 * mm, f"Page {document.page}")


def render_report_pdf(report: AssessmentReport) -> bytes:
    return render_report_sections(report.sections, title=TITLE)


def render_comparison_pdf(report: AssessmentComparison) -> bytes:
    table = None
    if report.rows:
        headings = ["Parameter", "Previous value", "Current value", "Difference"]
        cells = [[paragraph(heading, LABEL) for heading in headings]]
        cells.extend(
            [value_paragraph(value) for value in (row.parameter, row.previous, row.current, row.difference)]
            for row in report.rows
        )
        table = LongTable(cells, colWidths=[65 * mm, 34 * mm, 34 * mm, 34 * mm], repeatRows=1, hAlign="LEFT")
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), HexColor("#e5f1ec")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [HexColor("#ffffff"), HexColor("#f3f7f5")]),
            ("LINEBELOW", (0, 0), (-1, -1), .5, RULE),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
    return render_report_sections(comparison_sections(report), title="Assessment Comparison Report", table=table)


def render_report_sections(sections: list[ReportSection], *, title: str, table: Flowable | None = None) -> bytes:
    buffer = BytesIO()
    document = SimpleDocTemplate(buffer, pagesize=A4, title=title, author="Physio AI",
                                 leftMargin=19 * mm, rightMargin=19 * mm, topMargin=20 * mm, bottomMargin=20 * mm)
    story = [paragraph(title, TITLE_STYLE)]
    for section in sections:
        story.extend(section_content(section))
    if table is not None:
        story.append(table)
    marks = partial(page_marks, title=title)
    document.build(story, onFirstPage=marks, onLaterPages=marks)
    return buffer.getvalue()
