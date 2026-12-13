param(
  [Parameter(Mandatory = $true)]
  [string]$SelfExe,
  [switch]$DryRun
)

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class PhotoBridgeKeyboard
{
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte virtualKey, byte scanCode, uint flags, UIntPtr extraInfo);
}
"@

$foreground = [PhotoBridgeKeyboard]::GetForegroundWindow()
if ($foreground -eq [IntPtr]::Zero) {
  exit 3
}

[uint32]$processId = 0
[PhotoBridgeKeyboard]::GetWindowThreadProcessId($foreground, [ref]$processId) | Out-Null
if ($processId -eq 0) {
  exit 3
}

try {
  $foregroundProcess = Get-Process -Id $processId -ErrorAction Stop
  $foregroundPath = [System.IO.Path]::GetFullPath($foregroundProcess.Path)
  $selfPath = [System.IO.Path]::GetFullPath($SelfExe)
  if ($foregroundPath -eq $selfPath) {
    exit 4
  }
} catch {
  exit 5
}

if ($DryRun) {
  exit 0
}

Start-Sleep -Milliseconds 80
[PhotoBridgeKeyboard]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
[PhotoBridgeKeyboard]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 35
[PhotoBridgeKeyboard]::keybd_event(0x56, 0, 2, [UIntPtr]::Zero)
[PhotoBridgeKeyboard]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
exit 0
