import { NextResponse } from "next/server";
import { parseLeadSpreadsheet } from "@/lib/fileParser";
import {
  DEMO_COLUMN_MAPPING,
  DEMO_HEADERS,
  DEMO_LEADS_ROWS,
} from "@/lib/demoData";

/**
 * POST /api/parse
 * Parses an uploaded CSV/XLSX (without creating a job yet) so the user can
 * inspect detected columns, preview rows, and confirm/adjust column mapping.
 */
export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => ({}))) as {
        useDemo?: boolean;
      };
      if (body.useDemo) {
        return NextResponse.json({
          fileName: "demo-leads.csv",
          fileType: "csv",
          headers: DEMO_HEADERS,
          rowCount: DEMO_LEADS_ROWS.length,
          previewRows: DEMO_LEADS_ROWS.slice(0, 5),
          rows: DEMO_LEADS_ROWS,
          suggestedMapping: DEMO_COLUMN_MAPPING,
          isDemo: true,
        });
      }
      return NextResponse.json(
        { error: "Upload a .csv or .xlsx file, or pass { useDemo: true }." },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Please attach a .csv or .xlsx file." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const parsed = parseLeadSpreadsheet(Buffer.from(arrayBuffer), file.name);

    return NextResponse.json({
      fileName: file.name,
      fileType: parsed.fileType,
      headers: parsed.headers,
      rowCount: parsed.rows.length,
      previewRows: parsed.rows.slice(0, 5),
      rows: parsed.rows,
      suggestedMapping: parsed.suggestedMapping,
      isDemo: false,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to parse uploaded file.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
