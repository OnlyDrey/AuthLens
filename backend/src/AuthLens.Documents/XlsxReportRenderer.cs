using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;

namespace AuthLens.Documents;

public enum XlsxCellKind { Text, Integer, Decimal, DateText, HeatInteger }

/// <summary>One typed cell of an AuthLens XLSX export (RPT-01.4).</summary>
public readonly record struct XlsxCell(XlsxCellKind Kind, string? TextValue = null, double? NumberValue = null, int HeatLevel = 0)
{
    public static XlsxCell Text(string? value) => new(XlsxCellKind.Text, value ?? "");
    public static XlsxCell Int(long value) => new(XlsxCellKind.Integer, null, value);
    public static XlsxCell Decimal(double value) => new(XlsxCellKind.Decimal, null, value);
    public static XlsxCell Date(string? value) => new(XlsxCellKind.DateText, value ?? "");
    public static XlsxCell Heat(int value, int max)
    {
        if (value <= 0) return new(XlsxCellKind.Integer, null, 0);
        var ratio = max > 0 ? (double)value / max : 0;
        var level = ratio >= 0.67 ? 3 : ratio >= 0.34 ? 2 : 1;
        return new(XlsxCellKind.HeatInteger, null, value, level);
    }
}

/// <summary>One worksheet definition for <see cref="XlsxReportRenderer"/>.</summary>
public sealed record XlsxSheet(
    string Name,
    IReadOnlyList<string> Headers,
    IReadOnlyList<IReadOnlyList<XlsxCell>> Rows,
    int FreezeRows = 1,
    int FreezeColumns = 0,
    bool AutoFilter = true,
    IReadOnlyList<XlsxCell>? FooterRow = null);

/// <summary>Shared server-side XLSX workbook builder backed by the existing DocumentFormat.OpenXml (MIT) dependency.
/// Preserves SAP identifiers and leading zeros as inline text, guards against spreadsheet formula injection, keeps numeric counts as numeric
/// cells, freezes headers/identifier columns, applies bounded readable widths and autofilters, and refuses to silently truncate beyond Excel's row limit.</summary>
public static class XlsxReportRenderer
{
    public const string MediaType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    public const int MaxExcelRows = 1_048_576;
    private static readonly char[] FormulaTriggers = ['=', '+', '-', '@', '\t', '\r'];
    private static readonly char[] InvalidSheetChars = [':', '\\', '/', '?', '*', '[', ']'];

    /// <summary>Neutralizes leading spreadsheet formula characters on text cells while leaving genuine numeric cells untouched.</summary>
    public static string GuardText(string? value)
    {
        var clean = CleanText(value);
        if (clean.Length == 0) return "";
        return FormulaTriggers.Contains(clean[0]) ? "'" + clean : clean;
    }

    public static string CleanText(string? value) =>
        string.IsNullOrEmpty(value) ? "" : ReportText.Clean(JsonValue.Create(value));

    public static XlsxSheet BuildMetadataSheet(string title, IEnumerable<(string Label, string Value)> metadata)
    {
        var rows = new List<IReadOnlyList<XlsxCell>>
        {
            new[] { XlsxCell.Text("Report"), XlsxCell.Text(title) },
        };
        foreach (var (label, value) in metadata)
            rows.Add([XlsxCell.Text(label), XlsxCell.Text(value)]);
        return new XlsxSheet("Report Scope", ["Field", "Value"], rows, FreezeRows: 1, FreezeColumns: 0, AutoFilter: false);
    }

    public static byte[] Render(string title, IReadOnlyList<XlsxSheet> sheets, string? author = null)
    {
        if (sheets.Count == 0) throw new ReportRenderException(422, "At least one worksheet is required to generate an XLSX report.");
        foreach (var sheet in sheets)
        {
            var totalRows = 1 + sheet.Rows.Count + (sheet.FooterRow is not null ? 1 : 0);
            if (totalRows > MaxExcelRows)
                throw new ReportRenderException(422, $"Worksheet '{sheet.Name}' has {sheet.Rows.Count:N0} rows, which exceeds Excel's {MaxExcelRows:N0}-row limit. Narrow the report filters or export CSV instead.");
        }

        using var stream = new MemoryStream();
        using (var document = SpreadsheetDocument.Create(stream, SpreadsheetDocumentType.Workbook, true))
        {
            document.PackageProperties.Title = CleanText(title);
            document.PackageProperties.Creator = string.IsNullOrWhiteSpace(author) ? "AuthLens" : CleanText(author);
            document.PackageProperties.Created = DateTime.UtcNow;

            var workbookPart = document.AddWorkbookPart();
            workbookPart.Workbook = new Workbook();
            var stylesPart = workbookPart.AddNewPart<WorkbookStylesPart>();
            stylesPart.Stylesheet = BuildStylesheet();
            stylesPart.Stylesheet.Save();

            var sheetsNode = workbookPart.Workbook.AppendChild(new Sheets());
            var usedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            uint sheetId = 1;

            foreach (var sheet in sheets)
            {
                var safeName = UniqueSheetName(sheet.Name, usedNames);
                var wsPart = workbookPart.AddNewPart<WorksheetPart>();
                WriteWorksheet(wsPart, sheet);
                sheetsNode.Append(new Sheet
                {
                    Id = workbookPart.GetIdOfPart(wsPart),
                    SheetId = sheetId++,
                    Name = safeName,
                });
            }
            workbookPart.Workbook.Save();
        }

        var payload = stream.ToArray();
        if (payload.Length > ReportText.MaxOutput)
            throw new ReportRenderException(413, "XLSX export exceeds 32 MiB. Narrow the filters or export CSV instead.");
        return payload;
    }

    private static void WriteWorksheet(WorksheetPart wsPart, XlsxSheet sheet)
    {
        var colCount = Math.Max(1, sheet.Headers.Count);
        var widths = ComputeColumnWidths(sheet, colCount);

        var worksheet = new Worksheet();
        // SheetViews with optional frozen header rows and frozen identifier columns
        var sheetViews = new SheetViews();
        var sheetView = new SheetView { WorkbookViewId = 0U };
        if (sheet.FreezeRows > 0 || sheet.FreezeColumns > 0)
        {
            var topLeft = ColumnName(sheet.FreezeColumns + 1) + (sheet.FreezeRows + 1).ToString(CultureInfo.InvariantCulture);
            var pane = new Pane
            {
                State = PaneStateValues.Frozen,
                TopLeftCell = topLeft,
                ActivePane = sheet.FreezeRows > 0 && sheet.FreezeColumns > 0 ? PaneValues.BottomRight
                    : sheet.FreezeRows > 0 ? PaneValues.BottomLeft : PaneValues.TopRight,
            };
            if (sheet.FreezeRows > 0) pane.VerticalSplit = sheet.FreezeRows;
            if (sheet.FreezeColumns > 0) pane.HorizontalSplit = sheet.FreezeColumns;
            sheetView.Append(pane);
        }
        sheetViews.Append(sheetView);
        worksheet.Append(sheetViews);

        // Columns with readable bounded widths
        var cols = new Columns();
        for (var i = 0; i < colCount; i++)
        {
            cols.Append(new Column
            {
                Min = (uint)(i + 1),
                Max = (uint)(i + 1),
                Width = widths[i],
                CustomWidth = true,
            });
        }
        worksheet.Append(cols);

        var sheetData = new SheetData();
        uint rowIndex = 1;

        // Header row
        var headerRow = new Row { RowIndex = rowIndex };
        for (var c = 0; c < sheet.Headers.Count; c++)
            headerRow.Append(InlineTextCell(ColumnName(c + 1) + "1", GuardText(sheet.Headers[c]), styleIndex: 1U));
        sheetData.Append(headerRow);
        rowIndex++;

        // Data rows
        foreach (var values in sheet.Rows)
        {
            var row = new Row { RowIndex = rowIndex };
            var rowNum = rowIndex.ToString(CultureInfo.InvariantCulture);
            for (var c = 0; c < values.Count; c++)
                row.Append(CreateCell(ColumnName(c + 1) + rowNum, values[c], footer: false));
            sheetData.Append(row);
            rowIndex++;
        }

        var lastDataRow = rowIndex - 1;

        // Optional distinct totals / summary footer row (not inside autofilter range so sorting doesn't scramble totals)
        if (sheet.FooterRow is not null)
        {
            var footRow = new Row { RowIndex = rowIndex };
            var rowNum = rowIndex.ToString(CultureInfo.InvariantCulture);
            for (var c = 0; c < sheet.FooterRow.Count; c++)
                footRow.Append(CreateCell(ColumnName(c + 1) + rowNum, sheet.FooterRow[c], footer: true));
            sheetData.Append(footRow);
        }

        worksheet.Append(sheetData);

        if (sheet.AutoFilter && sheet.Headers.Count > 0 && sheet.Rows.Count > 0)
            worksheet.Append(new AutoFilter { Reference = $"A1:{ColumnName(sheet.Headers.Count)}{lastDataRow}" });

        wsPart.Worksheet = worksheet;
        wsPart.Worksheet.Save();
    }

    private static Cell CreateCell(string reference, XlsxCell item, bool footer)
    {
        switch (item.Kind)
        {
            case XlsxCellKind.Integer:
                return new Cell
                {
                    CellReference = reference,
                    DataType = CellValues.Number,
                    StyleIndex = footer ? 5U : 2U,
                    CellValue = new CellValue(((long)(item.NumberValue ?? 0)).ToString(CultureInfo.InvariantCulture)),
                };
            case XlsxCellKind.Decimal:
                return new Cell
                {
                    CellReference = reference,
                    DataType = CellValues.Number,
                    StyleIndex = footer ? 5U : 3U,
                    CellValue = new CellValue((item.NumberValue ?? 0).ToString(CultureInfo.InvariantCulture)),
                };
            case XlsxCellKind.HeatInteger:
                var style = footer ? 5U : item.HeatLevel switch { 3 => 8U, 2 => 7U, 1 => 6U, _ => 2U };
                return new Cell
                {
                    CellReference = reference,
                    DataType = CellValues.Number,
                    StyleIndex = style,
                    CellValue = new CellValue(((long)(item.NumberValue ?? 0)).ToString(CultureInfo.InvariantCulture)),
                };
            case XlsxCellKind.DateText:
                return InlineTextCell(reference, GuardText(item.TextValue), styleIndex: footer ? 4U : 0U);
            default:
                return InlineTextCell(reference, GuardText(item.TextValue), styleIndex: footer ? 4U : 0U);
        }
    }

    private static Cell InlineTextCell(string reference, string text, uint styleIndex)
    {
        var cell = new Cell
        {
            CellReference = reference,
            DataType = CellValues.InlineString,
            StyleIndex = styleIndex,
        };
        cell.Append(new InlineString(new Text(text) { Space = SpaceProcessingModeValues.Preserve }));
        return cell;
    }

    private static double[] ComputeColumnWidths(XlsxSheet sheet, int colCount)
    {
        var widths = new double[colCount];
        for (var c = 0; c < sheet.Headers.Count; c++)
            widths[c] = Math.Max(10, Math.Min(48, sheet.Headers[c].Length + 4));

        var sample = Math.Min(sheet.Rows.Count, 250);
        for (var r = 0; r < sample; r++)
        {
            var row = sheet.Rows[r];
            for (var c = 0; c < Math.Min(row.Count, colCount); c++)
            {
                var len = row[c].Kind is XlsxCellKind.Integer or XlsxCellKind.Decimal or XlsxCellKind.HeatInteger
                    ? (row[c].NumberValue?.ToString("N0", CultureInfo.InvariantCulture).Length ?? 1) + 3
                    : Math.Min(48, (row[c].TextValue?.Length ?? 0) + 3);
                if (len > widths[c]) widths[c] = len;
            }
        }
        if (sheet.FooterRow is not null)
        {
            for (var c = 0; c < Math.Min(sheet.FooterRow.Count, colCount); c++)
            {
                var len = sheet.FooterRow[c].Kind is XlsxCellKind.Integer or XlsxCellKind.Decimal or XlsxCellKind.HeatInteger
                    ? (sheet.FooterRow[c].NumberValue?.ToString("N0", CultureInfo.InvariantCulture).Length ?? 1) + 4
                    : Math.Min(48, (sheet.FooterRow[c].TextValue?.Length ?? 0) + 4);
                if (len > widths[c]) widths[c] = len;
            }
        }
        for (var c = 0; c < colCount; c++) widths[c] = Math.Clamp(widths[c], 10, 48);
        return widths;
    }

    private static string UniqueSheetName(string raw, HashSet<string> used)
    {
        var sb = new StringBuilder();
        foreach (var ch in CleanText(raw))
            sb.Append(InvalidSheetChars.Contains(ch) ? '_' : ch);
        var baseName = sb.ToString().Trim().Trim('\'');
        if (baseName.Length == 0) baseName = "Sheet";
        if (baseName.Length > 31) baseName = baseName[..31].TrimEnd();
        var candidate = baseName;
        var suffix = 2;
        while (!used.Add(candidate))
        {
            var tag = $" ({suffix++})";
            var prefix = baseName.Length + tag.Length > 31 ? baseName[..(31 - tag.Length)] : baseName;
            candidate = prefix + tag;
        }
        return candidate;
    }

    public static string ColumnName(int index)
    {
        var name = new StringBuilder();
        var value = index;
        while (value > 0)
        {
            value--;
            name.Insert(0, (char)('A' + (value % 26)));
            value /= 26;
        }
        return name.ToString();
    }

    private static Stylesheet BuildStylesheet()
    {
        var fonts = new Fonts(
            new Font(new FontSize { Val = 10 }, new FontName { Val = "Calibri" }),                                    // 0: normal
            new Font(new Bold(), new FontSize { Val = 10 }, new FontName { Val = "Calibri" })                         // 1: bold
        );

        var fills = new Fills(
            new Fill(new PatternFill { PatternType = PatternValues.None }),                                           // 0: none
            new Fill(new PatternFill { PatternType = PatternValues.Gray125 }),                                        // 1: gray125 (required by OOXML)
            new Fill(new PatternFill(new ForegroundColor { Rgb = "FFE8EDF3" }) { PatternType = PatternValues.Solid }), // 2: header fill
            new Fill(new PatternFill(new ForegroundColor { Rgb = "FFF4F6F9" }) { PatternType = PatternValues.Solid }), // 3: footer fill
            new Fill(new PatternFill(new ForegroundColor { Rgb = "FFFCECEF" }) { PatternType = PatternValues.Solid }), // 4: heat low
            new Fill(new PatternFill(new ForegroundColor { Rgb = "FFF7CFD6" }) { PatternType = PatternValues.Solid }), // 5: heat med
            new Fill(new PatternFill(new ForegroundColor { Rgb = "FFF0AAB6" }) { PatternType = PatternValues.Solid })  // 6: heat high
        );

        var borders = new Borders(
            new Border(),                                                                                             // 0: none
            new Border(new BottomBorder(new Color { Rgb = "FF758296" }) { Style = BorderStyleValues.Thin }),          // 1: header bottom
            new Border(new TopBorder(new Color { Rgb = "FF758296" }) { Style = BorderStyleValues.Thin })              // 2: footer top
        );

        var formats = new CellFormats(
            // 0: normal text
            new CellFormat { FontId = 0, FillId = 0, BorderId = 0, Alignment = new Alignment { Vertical = VerticalAlignmentValues.Top } },
            // 1: header
            new CellFormat { FontId = 1, FillId = 2, BorderId = 1, ApplyFont = true, ApplyFill = true, ApplyBorder = true, Alignment = new Alignment { Vertical = VerticalAlignmentValues.Center } },
            // 2: integer
            new CellFormat { FontId = 0, FillId = 0, BorderId = 0, NumberFormatId = 3, ApplyNumberFormat = true, Alignment = new Alignment { Horizontal = HorizontalAlignmentValues.Right } },
            // 3: decimal
            new CellFormat { FontId = 0, FillId = 0, BorderId = 0, NumberFormatId = 4, ApplyNumberFormat = true, Alignment = new Alignment { Horizontal = HorizontalAlignmentValues.Right } },
            // 4: footer text
            new CellFormat { FontId = 1, FillId = 3, BorderId = 2, ApplyFont = true, ApplyFill = true, ApplyBorder = true },
            // 5: footer integer
            new CellFormat { FontId = 1, FillId = 3, BorderId = 2, NumberFormatId = 3, ApplyFont = true, ApplyFill = true, ApplyBorder = true, ApplyNumberFormat = true, Alignment = new Alignment { Horizontal = HorizontalAlignmentValues.Right } },
            // 6: heat low
            new CellFormat { FontId = 0, FillId = 4, BorderId = 0, NumberFormatId = 3, ApplyFill = true, ApplyNumberFormat = true, Alignment = new Alignment { Horizontal = HorizontalAlignmentValues.Right } },
            // 7: heat medium
            new CellFormat { FontId = 0, FillId = 5, BorderId = 0, NumberFormatId = 3, ApplyFill = true, ApplyNumberFormat = true, Alignment = new Alignment { Horizontal = HorizontalAlignmentValues.Right } },
            // 8: heat high
            new CellFormat { FontId = 1, FillId = 6, BorderId = 0, NumberFormatId = 3, ApplyFont = true, ApplyFill = true, ApplyNumberFormat = true, Alignment = new Alignment { Horizontal = HorizontalAlignmentValues.Right } }
        );

        return new Stylesheet(fonts, fills, borders, formats);
    }
}
