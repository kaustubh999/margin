# Stays running so the hotkey feels instant. Each line on stdin means "copy the selection now".
# Answers with: <1 if something was copied, else 0><tab><title of the active window>
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace Margin -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int max);
'@

while ($null -ne [Console]::In.ReadLine()) {
  # Wait until Shift, Ctrl, Alt and Win are released, or they would mix with the copy keys.
  while (16, 17, 18, 91, 92 | Where-Object { [Margin.Win]::GetAsyncKeyState($_) -band 0x8000 }) { Start-Sleep -Milliseconds 15 }

  $title = New-Object System.Text.StringBuilder 512
  [void][Margin.Win]::GetWindowText([Margin.Win]::GetForegroundWindow(), $title, 512)
  $before = [Margin.Win]::GetClipboardSequenceNumber()

  # Ctrl+Insert copies like Ctrl+C but never stops a program running in a terminal.
  [System.Windows.Forms.SendKeys]::SendWait('^{INSERT}')
  $copied = 0
  for ($i = 0; $i -lt 30 -and -not $copied; $i++) {
    Start-Sleep -Milliseconds 15
    if ([Margin.Win]::GetClipboardSequenceNumber() -ne $before) { $copied = 1 }
  }
  [Console]::Out.WriteLine("$copied`t$title")
}
