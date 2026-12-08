using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Windows.Forms;
using System.Drawing;
using System.Linq;
[assembly:AssemblyProduct("SSD Library Setup")]
[assembly:AssemblyFileVersion("1.0.0.0")]
class Setup : Form {
 TextBox dest=new TextBox(),source=new TextBox(); CheckBox desktop=new CheckBox(); Button install=new Button(); Label status=new Label();
 static string DefaultFolder(){return Path.Combine(Path.GetPathRoot(Environment.SystemDirectory),Environment.UserName,"users","funapps","SSD Library");}
 void AddText(string text,int y){Controls.Add(new Label{Text=text,Left=20,Top=y,Width=535,Height=24});}
 void Field(TextBox box,int y){box.SetBounds(20,y,445,25);Controls.Add(box);var browse=new Button{Text="Browse...",Left=475,Top=y-1,Width=78};Controls.Add(browse);browse.Click+=(s,e)=>{using(var f=new FolderBrowserDialog()){if(f.ShowDialog()==DialogResult.OK)box.Text=f.SelectedPath;}};}
 Setup(){
  Text="Install SSD Library";Font=new Font("Segoe UI",10);ClientSize=new Size(578,325);FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;StartPosition=FormStartPosition.CenterScreen;Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  AddText("Install folder",18);Field(dest,45);dest.Text=DefaultFolder();
  AddText("Existing library folder (optional, to keep profiles and SSD pairing)",92);Field(source,120);
  desktop.Text="Add a desktop shortcut";desktop.SetBounds(20,166,420,28);desktop.Checked=true;Controls.Add(desktop);
  status.SetBounds(20,204,530,52);status.Text="Setup adds SSD Library to Start and enables opening on SSD reconnect.";Controls.Add(status);
  install.Text="Install";install.SetBounds(435,268,118,36);Controls.Add(install);AcceptButton=install;
  install.Click+=(s,e)=>{try{install.Enabled=false;status.Text="Installing application files...";Refresh();Run(dest.Text,source.Text,desktop.Checked);MessageBox.Show("Installation complete. Open SSD Library from Start at any time.","SSD Library");Process.Start(Path.Combine(Path.GetFullPath(dest.Text),"SSD Library.exe"));Close();}catch(Exception ex){status.Text=ex.Message;install.Enabled=true;}};
 }
 static void Extract(string folder){
  folder=Path.GetFullPath(folder).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
  using(var zip=new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"),ZipArchiveMode.Read)){
   foreach(var file in zip.Entries){
    var target=Path.GetFullPath(Path.Combine(folder,file.FullName));
    if(!target.StartsWith(folder,StringComparison.OrdinalIgnoreCase))throw new IOException("Invalid package path.");
    Directory.CreateDirectory(Path.GetDirectoryName(target));
    if(File.Exists(target)){using(var a=file.Open())using(var b=File.OpenRead(target))using(var sha=System.Security.Cryptography.SHA256.Create()){if(sha.ComputeHash(a).SequenceEqual(sha.ComputeHash(b)))continue;}}
    var temp=target+"."+Guid.NewGuid().ToString("N")+".tmp";
    try{using(var a=file.Open())using(var b=File.Create(temp))a.CopyTo(b);
     if(File.Exists(target))File.Replace(temp,target,null);else File.Move(temp,target);
    }finally{if(File.Exists(temp))File.Delete(temp);}
   }
  }
 }
 static void Run(string folder,string source,bool desktop,string shortcutRoot=null){
  if(!Path.IsPathRooted(folder))throw new IOException("Select an absolute install folder.");
  folder=Path.GetFullPath(folder);
  if(Directory.Exists(folder)&&Directory.EnumerateFileSystemEntries(folder).Any()&&!File.Exists(Path.Combine(folder,"SSD Library.exe")))throw new IOException("Choose an empty SSD Library folder, or the existing installed application folder.");
  string from=null;
  if(!String.IsNullOrWhiteSpace(source)){
   from=Path.GetFullPath(source);
   if(!Directory.Exists(Path.Combine(from,".vault-local")))from=Path.Combine(from,"app");
   if(!File.Exists(Path.Combine(from,".vault-local","profiles.json"))||!File.Exists(Path.Combine(from,"selected-ssd.json")))throw new IOException("Choose the existing library folder containing profiles and SSD pairing.");
   if(Directory.Exists(Path.Combine(folder,"app",".vault-local")))throw new IOException("This installation already has private settings. Leave the existing library field empty.");
  }
  Extract(folder);
  var app=Path.Combine(folder,"app");
  var privateDir=Path.Combine(app,".vault-local");
  var acl=new System.Security.AccessControl.DirectorySecurity();
  acl.SetAccessRuleProtection(true,false);
  var owner=System.Security.Principal.WindowsIdentity.GetCurrent().User;
  var inherit=System.Security.AccessControl.InheritanceFlags.ContainerInherit|System.Security.AccessControl.InheritanceFlags.ObjectInherit;
  acl.AddAccessRule(new System.Security.AccessControl.FileSystemAccessRule(owner,System.Security.AccessControl.FileSystemRights.FullControl,inherit,System.Security.AccessControl.PropagationFlags.None,System.Security.AccessControl.AccessControlType.Allow));
  if(!Directory.Exists(privateDir))Directory.CreateDirectory(privateDir,acl);
  if(from!=null){
   foreach(var name in new[]{"profiles.json","Admin key.txt","server.pem","server.key","server.pfx","SSD Library CA.cer","certificate-address.txt"}){
    var original=Path.Combine(from,".vault-local",name);
    if(File.Exists(original))File.Copy(original,Path.Combine(privateDir,name),false);
   }
   File.Copy(Path.Combine(from,"selected-ssd.json"),Path.Combine(app,"selected-ssd.json"),false);
  }
  using(var p=Process.Start(new ProcessStartInfo("powershell.exe","-NoProfile -ExecutionPolicy Bypass -File \""+Path.Combine(app,"install-shortcuts.ps1")+"\""+(desktop?" -Desktop":"")+(shortcutRoot==null?"":" -ShortcutRoot \""+shortcutRoot+"\"")){UseShellExecute=false,CreateNoWindow=true})){p.WaitForExit();if(p.ExitCode!=0)throw new IOException("Shortcut setup failed.");}
 }
 [STAThread] static int Main(string[] args){
  try{if(args.Length==3&&args[0]=="--test-install"){Run(args[1],null,true,args[2]);return 0;}if(args.Length==2&&args[0]=="--extract"){Extract(args[1]);return 0;}Application.EnableVisualStyles();Application.Run(new Setup());return 0;}
  catch(Exception e){if(args.Length==0)MessageBox.Show(e.Message,"SSD Library Setup");else Console.Error.WriteLine(e.ToString());return 1;}
 }
}
