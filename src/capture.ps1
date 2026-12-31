# Stays running so the hotkey feels instant. Each line on stdin means "copy the selection now".
# Answers with: <1 if something was copied, else 0><tab><title of the active window>
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -Namespace Margin -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int max);
'@

# Ctrl+Insert copies like Ctrl+C but never stops a program running in a terminal.
function Send-Copy {
  $none = [UIntPtr]::Zero
  [Margin.Win]::keybd_event(0x11, 0x1D, 0, $none) # Ctrl down
  [Margin.Win]::keybd_event(0x2D, 0x52, 1, $none) # Insert down
  [Margin.Win]::keybd_event(0x2D, 0x52, 3, $none) # Insert up
  [Margin.Win]::keybd_event(0x11, 0x1D, 2, $none) # Ctrl up
}

# Shift, Ctrl, Alt, Win, or they would mix with the copy keys.
function Test-Held { [bool](16, 17, 18, 91, 92 | Where-Object { [Margin.Win]::GetAsyncKeyState($_) -band 0x8000 }) }

while ($null -ne [Console]::In.ReadLine()) {
  $title = New-Object System.Text.StringBuilder 512
  [void][Margin.Win]::GetWindowText([Margin.Win]::GetForegroundWindow(), $title, 512)
  $before = [Margin.Win]::GetClipboardSequenceNumber()

  # An app can miss the keys while the hotkey itself is still being released, so try up to three times.
  $copied = 0
  for ($try = 0; $try -lt 3 -and -not $copied; $try++) {
    while (Test-Held) { Start-Sleep -Milliseconds 15 }
    Start-Sleep -Milliseconds 30
    Send-Copy
    for ($i = 0; $i -lt 15 -and -not $copied; $i++) {
      Start-Sleep -Milliseconds 15
      if ([Margin.Win]::GetClipboardSequenceNumber() -ne $before) { $copied = 1 }
    }
  }
  [Console]::Out.WriteLine("$copied`t$title")
}
