using System;
using System.Diagnostics;
using System.IO;

internal static class SetupLauncher
{
    [STAThread]
    private static int Main()
    {
        string packageRoot = AppDomain.CurrentDomain.BaseDirectory;
        string installerScript = Path.Combine(
            packageRoot,
            "Install-ScribeFlow.ps1"
        );

        if (!File.Exists(installerScript))
        {
            Console.Error.WriteLine(
                "Install-ScribeFlow.ps1 must remain beside ScribeFlow Setup.exe."
            );
            return 2;
        }

        var startInfo = new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments =
                "-NoProfile -ExecutionPolicy Bypass -File \"" +
                installerScript +
                "\"",
            WorkingDirectory = packageRoot,
            UseShellExecute = false
        };

        using (Process process = Process.Start(startInfo))
        {
            process.WaitForExit();
            return process.ExitCode;
        }
    }
}
