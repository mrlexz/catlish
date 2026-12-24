# win.ps1 shot <file>  |  click <x> <y>  |  front  |  tree  |  press <name>
# tree lists everything readable in the app's windows; press works on things scrolled out of view
param([string]$do, [string]$a, [string]$b)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Drawing, System.Windows.Forms, UIAutomationClient, UIAutomationTypes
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
function Elements {
  $all = [Windows.Automation.Condition]::TrueCondition
  $ids = @(Get-Process catlish -ErrorAction Ignore | ForEach-Object Id)
  foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', $all)) {
    if ($ids -contains $w.Current.ProcessId) { $w.FindAll('Descendants', $all) }
  }
}
switch ($do) {
  'tree' {
    $list = foreach ($e in Elements) { try { $c = $e.Current; $r = $c.BoundingRectangle
      if ($c.Name) { @{ name = $c.Name; type = $c.ControlType.ProgrammaticName; x = "$($r.X)"; y = "$($r.Y)"; w = "$($r.Width)"; h = "$($r.Height)" } } } catch {} }
    ConvertTo-Json -Compress @($list)
  }
  'press' {
    foreach ($e in Elements) { if ($e.Current.Name -eq $a) { $p = $null
      if ($e.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { $p.Toggle(); 'toggled'; break }
      if ($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke(); 'invoked'; break } } }
  }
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
