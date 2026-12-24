# win.ps1 shot <file>  |  win.ps1 click <x> <y>  |  win.ps1 front
param([string]$do, [string]$a, [string]$b)
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class W {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  public static string Front() { var h = GetForegroundWindow(); var s = new StringBuilder(200); GetClassName(h, s, 200); return h + " " + s; }
}
"@
[void][W]::SetProcessDPIAware()
switch ($do) {
  'shot' {
    $r = [Windows.Forms.SystemInformation]::VirtualScreen
    $img = New-Object Drawing.Bitmap $r.Width, $r.Height
    [Drawing.Graphics]::FromImage($img).CopyFromScreen($r.Location, [Drawing.Point]::Empty, $r.Size)
    $img.Save($a)
  }
  'click' {
    [void][W]::SetCursorPos([int]$a, [int]$b); Start-Sleep -Milliseconds 400
    [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  }
  'front' { [W]::Front() }
}
