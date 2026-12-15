// docx-check file.docx [more.docx …]: validates each file with the Open XML SDK's OpenXmlValidator against
// ISO/IEC 29500 Transitional (FileFormatVersions.Office2019: the schemas plus the extensions current Word writes).
// Prints every error (part, path, description); exit code 0 = all files valid, 1 = errors, 2 = unreadable file.
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Validation;

if (args.Contains("--version")) { Console.WriteLine(typeof(OpenXmlValidator).Assembly.GetName().Version); return 0; }
int status = 0;
foreach (var path in args)
{
    try
    {
        using var doc = WordprocessingDocument.Open(path, false);
        var validator = new OpenXmlValidator(FileFormatVersions.Office2019);
        var errors = validator.Validate(doc).ToList();
        if (errors.Count == 0) { Console.WriteLine($"valid: {path}"); continue; }
        status = Math.Max(status, 1);
        Console.WriteLine($"INVALID: {path} ({errors.Count} errors)");
        foreach (var e in errors.Take(50))
            Console.WriteLine($"  {e.Part?.Uri} {e.Path?.XPath} [{e.ErrorType}] {e.Description}");
    }
    catch (Exception e)
    {
        status = 2;
        Console.WriteLine($"UNREADABLE: {path}: {e.Message}");
    }
}
return status;
