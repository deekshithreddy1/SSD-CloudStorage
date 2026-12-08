using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
[assembly:System.Reflection.AssemblyProduct("SSD Library")]
[assembly:System.Reflection.AssemblyFileVersion("1.0.0.0")]
class Launcher {
 [STAThread] static void Main(string[] args) {
  try {
   string root=AppDomain.CurrentDomain.BaseDirectory;
   string script=Path.Combine(root,"app","open-installed.ps1");
   bool background=Array.IndexOf(args,"--background")>=0;
   Process.Start(new ProcessStartInfo("powershell.exe","-NoProfile -ExecutionPolicy Bypass -File \""+script+"\""+(background?" -Background":"")){
    UseShellExecute=false,WorkingDirectory=root,CreateNoWindow=true
   });
  }catch(Exception e){MessageBox.Show(e.Message,"SSD Library");}
 }
}
