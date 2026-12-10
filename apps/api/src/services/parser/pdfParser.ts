import type { ParsedBlock, ParsedDocument } from "./types.js";

interface RawSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LineCell {
  xStart: number;
  xEnd: number;
  text: string;
}

interface VisualLine {
  y: number;
  height: number;
  cells: LineCell[];
  fullText: string;
}

function median(values: number[]): number {
  if (values.length === 0) return 10;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function escapeMarkdownCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function isLikelyHeading(text: string, height: number, bodyHeight: number): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 140) return false;
  if (height >= bodyHeight * 1.18 && trimmed.length >= 2) return true;
  if (/^(section|chapter|part|appendix)\s+[0-9a-z]+[:.\s-]/i.test(trimmed)) return true;
  if (/^\d+(\.\d+){0,3}\.?\s+[A-Z][A-Za-z0-9\s,&/-]{2,90}$/.test(trimmed)) return true;
  // Short ALL CAPS heading
  const letters = trimmed.replace(/[^a-zA-Z]/g, "");
  if (
    letters.length >= 4 &&
    letters.length <= 70 &&
    letters === letters.toUpperCase() &&
    !/[.;!?]$/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

function buildVisualLines(spans: RawSpan[], bodyHeight: number): VisualLine[] {
  if (spans.length === 0) return [];
  // Sort top-to-bottom (higher y first in PDF coordinate space)
  const sorted = [...spans].sort((a, b) => b.y - a.y || a.x - b.x);
  const yTol = Math.max(3, bodyHeight * 0.45);

  const rowGroups: RawSpan[][] = [];
  for (const span of sorted) {
    const lastGroup = rowGroups[rowGroups.length - 1];
    if (!lastGroup) {
      rowGroups.push([span]);
      continue;
    }
    const avgY =
      lastGroup.reduce((acc, s) => acc + s.y, 0) / lastGroup.length;
    if (Math.abs(span.y - avgY) <= yTol) {
      lastGroup.push(span);
    } else {
      rowGroups.push([span]);
    }
  }

  const lines: VisualLine[] = [];
  for (const group of rowGroups) {
    group.sort((a, b) => a.x - b.x);
    const lineHeight = median(group.map((s) => s.height));
    const cellGapThreshold = Math.max(12, lineHeight * 1.15);

    const cells: LineCell[] = [];
    for (const span of group) {
      const text = span.str.replace(/\s+/g, " ").trim();
      if (!text) continue;

      const prev = cells[cells.length - 1];
      if (!prev) {
        cells.push({
          xStart: span.x,
          xEnd: span.x + Math.max(span.width, text.length * lineHeight * 0.45),
          text,
        });
        continue;
      }

      const gap = span.x - prev.xEnd;
      if (gap >= cellGapThreshold) {
        cells.push({
          xStart: span.x,
          xEnd: span.x + Math.max(span.width, text.length * lineHeight * 0.45),
          text,
        });
      } else {
        const needsSpace =
          gap > Math.max(1.2, lineHeight * 0.12) &&
          !prev.text.endsWith(" ") &&
          !text.startsWith(" ");
        prev.text = needsSpace ? `${prev.text} ${text}` : `${prev.text}${text}`;
        prev.xEnd = Math.max(
          prev.xEnd,
          span.x + Math.max(span.width, text.length * lineHeight * 0.45)
        );
      }
    }

    if (cells.length === 0) continue;

    // Also split a single cell if it contains 3+ consecutive spaces (fixed-width table)
    const expandedCells: LineCell[] = [];
    for (const c of cells) {
      if (/\s{3,}/.test(c.text)) {
        const parts = c.text.split(/\s{3,}/).filter((p) => p.trim().length > 0);
        const totalChars = Math.max(1, c.text.length);
        const totalWidth = Math.max(10, c.xEnd - c.xStart);
        let offset = 0;
        for (const p of parts) {
          const idx = c.text.indexOf(p, offset);
          const ratioStart = idx / totalChars;
          const ratioEnd = (idx + p.length) / totalChars;
          expandedCells.push({
            xStart: c.xStart + ratioStart * totalWidth,
            xEnd: c.xStart + ratioEnd * totalWidth,
            text: p.trim(),
          });
          offset = idx + p.length;
        }
      } else {
        expandedCells.push(c);
      }
    }

    lines.push({
      y: median(group.map((s) => s.y)),
      height: lineHeight,
      cells: expandedCells,
      fullText: expandedCells.map((c) => c.text).join(" "),
    });
  }

  return lines;
}

function clusterColumnAnchors(tableLines: VisualLine[]): number[] {
  const xStarts: number[] = [];
  for (const line of tableLines) {
    for (const cell of line.cells) {
      xStarts.push(cell.xStart);
    }
  }
  xStarts.sort((a, b) => a - b);

  const anchors: number[] = [];
  const colTol = 18;
  for (const x of xStarts) {
    const existingIdx = anchors.findIndex((a) => Math.abs(a - x) <= colTol);
    if (existingIdx === -1) {
      anchors.push(x);
    } else {
      // Smoothly update anchor average
      anchors[existingIdx] = (anchors[existingIdx] + x) / 2;
    }
  }
  return anchors.sort((a, b) => a - b);
}

function formatLinesAsMarkdownTable(tableLines: VisualLine[]): string {
  const anchors = clusterColumnAnchors(tableLines);
  const numCols = Math.max(2, anchors.length);

  const rows: string[][] = [];
  for (const line of tableLines) {
    // Handle single-cell continuation lines aligned with column > 0
    if (line.cells.length === 1 && rows.length > 0) {
      const cell = line.cells[0];
      let bestCol = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        const d = Math.abs(cell.xStart - anchors[i]);
        if (d < bestDist) {
          bestDist = d;
          bestCol = i;
        }
      }
      if (bestCol > 0 && bestDist <= 28) {
        const prevRow = rows[rows.length - 1];
        prevRow[bestCol] = prevRow[bestCol]
          ? `${prevRow[bestCol]} ${escapeMarkdownCell(cell.text)}`
          : escapeMarkdownCell(cell.text);
        continue;
      }
    }

    const row = new Array<string>(numCols).fill("");
    for (const cell of line.cells) {
      let bestCol = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i++) {
        const d = Math.abs(cell.xStart - anchors[i]);
        if (d < bestDist) {
          bestDist = d;
          bestCol = i;
        }
      }
      const cleaned = escapeMarkdownCell(cell.text);
      row[bestCol] = row[bestCol] ? `${row[bestCol]} ${cleaned}` : cleaned;
    }
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }

  if (rows.length < 2) {
    return tableLines.map((l) => l.fullText).join("\n");
  }

  // Drop columns that are completely empty across all rows
  const nonEmptyColIndices: number[] = [];
  for (let c = 0; c < numCols; c++) {
    if (rows.some((r) => r[c] && r[c].length > 0)) {
      nonEmptyColIndices.push(c);
    }
  }
  if (nonEmptyColIndices.length < 2) {
    return tableLines.map((l) => l.fullText).join("\n");
  }

  const normalizedRows = rows.map((r) => nonEmptyColIndices.map((idx) => r[idx] || ""));
  const header = normalizedRows[0];
  const separator = header.map(() => "---");
  const body = normalizedRows.slice(1);

  const mdLines = [
    `| ${header.join(" | ")} |`,
    `| ${separator.join(" | ")} |`,
    ...body.map((r) => `| ${r.join(" | ")} |`),
  ];
  return mdLines.join("\n");
}

export async function parsePdfBuffer(buffer: Buffer): Promise<ParsedDocument> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    verbosity: 0,
  });
  const pdf = await loadingTask.promise;

  const pageSpans: RawSpan[][] = [];
  const allHeights: number[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const spans: RawSpan[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str || item.str.trim() === "") continue;
      const t = item.transform as number[];
      const height = Math.hypot(t[2], t[3]) || item.height || 10;
      spans.push({
        str: item.str,
        x: t[4],
        y: t[5],
        width: item.width || 0,
        height,
      });
      allHeights.push(height);
    }
    pageSpans.push(spans);
  }

  const bodyHeight = median(allHeights);
  const blocks: ParsedBlock[] = [];
  const headings: string[] = [];
  let currentSection: string | null = null;
  let tableCount = 0;

  for (let pageIdx = 0; pageIdx < pageSpans.length; pageIdx++) {
    const pageNumber = pageIdx + 1;
    const lines = buildVisualLines(pageSpans[pageIdx], bodyHeight);

    let i = 0;
    let proseBuffer: string[] = [];

    const flushProse = () => {
      if (proseBuffer.length === 0) return;
      const text = proseBuffer.join("\n").trim();
      if (text) {
        blocks.push({
          type: "prose",
          pageNumber,
          sectionPath: currentSection,
          content: text,
        });
      }
      proseBuffer = [];
    };

    while (i < lines.length) {
      const line = lines[i];

      // Check for a table starting at line i:
      // At least 2 consecutive lines with >= 2 cells (allowing single-cell indented continuations inside)
      if (line.cells.length >= 2) {
        let j = i + 1;
        let multiCellCount = 1;
        while (j < lines.length) {
          const nextLine = lines[j];
          const prevLine = lines[j - 1];
          const yGap = prevLine.y - nextLine.y;
          if (yGap > Math.max(36, bodyHeight * 3.5)) break;

          if (nextLine.cells.length >= 2) {
            multiCellCount++;
            j++;
          } else if (
            nextLine.cells.length === 1 &&
            nextLine.cells[0].xStart > line.cells[0].xStart + 25 &&
            !isLikelyHeading(nextLine.fullText, nextLine.height, bodyHeight)
          ) {
            // Indented wrapped cell inside table
            j++;
          } else {
            break;
          }
        }

        if (multiCellCount >= 2) {
          flushProse();
          const tableLines = lines.slice(i, j);
          const mdTable = formatLinesAsMarkdownTable(tableLines);
          const isTable = mdTable.includes("\n| ---");
          blocks.push({
            type: isTable ? "table" : "prose",
            pageNumber,
            sectionPath: currentSection,
            content: mdTable,
          });
          if (isTable) tableCount++;
          i = j;
          continue;
        }
      }

      // Single-line heading check
      if (
        line.cells.length === 1 &&
        isLikelyHeading(line.fullText, line.height, bodyHeight)
      ) {
        flushProse();
        currentSection = line.fullText.trim();
        headings.push(currentSection);
        blocks.push({
          type: "heading",
          pageNumber,
          sectionPath: currentSection,
          content: currentSection,
        });
        i++;
        continue;
      }

      proseBuffer.push(line.fullText);
      i++;
    }

    flushProse();
  }

  await pdf.destroy();

  const wordCount = blocks.reduce(
    (sum, b) => sum + b.content.split(/\s+/).filter(Boolean).length,
    0
  );

  return {
    pageCount: pdf.numPages,
    blocks,
    headings: Array.from(new Set(headings)),
    tableCount,
    wordCount,
  };
}
