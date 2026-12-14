// "Vibe Editor.exe": two small jobs, no dependencies beyond what Windows brings.
//
//   Vibe Editor.exe                   the help window: what is ready, how to start, links
//   Vibe Editor.exe --with-premiere   runs the assistant without a window for as long as Premiere is open
//
// Built by scripts/package/launcher.mjs with the C# compiler that is part of Windows (C# 5).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Vibe Editor")]
[assembly: AssemblyProduct("Vibe Editor")]
[assembly: AssemblyDescription("AI assistant for Adobe Premiere Pro")]

static class Program
{
    public static readonly string Root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--with-premiere") return Run();
        if (args.Length > 0 && args[0] == "--guide-to") return Guide.SavePicture(args);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Guide());
        return 0;
    }

    public static bool PremiereIsOpen()
    {
        foreach (Process process in Process.GetProcesses())
            using (process)
                if (process.ProcessName.StartsWith("Adobe Premiere Pro", StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    // The assistant is a child without a window. We hold the other end of its input: when we let go,
    // or are ended ourselves, it notices, finishes what it is writing, and stops.
    static int Run()
    {
        bool first;
        using (new Mutex(true, "Local\\VibeEditorWithPremiere", out first))
        {
            if (!first) return 0;
            ProcessStartInfo start = new ProcessStartInfo(Path.Combine(Root, "node\\node.exe"), "\"" + Path.Combine(Root, "app\\bridge.mjs") + "\"");
            start.WorkingDirectory = Root;
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.RedirectStandardInput = true;
            // Premiere starts us with a pipe for our output that nobody reads. Handed on, it is full after
            // four kilobytes and the assistant then stands still for good. So we take its output and drop it;
            // the same lines are in its log file.
            start.RedirectStandardOutput = true;
            start.RedirectStandardError = true;
            start.EnvironmentVariables["VIBE_STOP_WITH_STDIN"] = "1";
            start.EnvironmentVariables.Remove("VIBE_OPEN_UI");
            using (Process bridge = Process.Start(start))
            {
                bridge.BeginOutputReadLine();
                bridge.BeginErrorReadLine();
                while (!bridge.WaitForExit(2000)) if (!PremiereIsOpen()) break;
                if (!bridge.HasExited)
                {
                    bridge.StandardInput.Close();
                    if (!bridge.WaitForExit(12000)) bridge.Kill();
                }
                return bridge.ExitCode;
            }
        }
    }
}

/// A list to choose from in the colors of this window. Windows' own draws a bright blue bar over the
/// chosen line whenever it has the keyboard, and a white button, whatever colors it is given.
class LanguagePicker : ComboBox
{
    static readonly Color Face = Color.FromArgb(44, 44, 46), Hover = Color.FromArgb(56, 56, 59), Edge = Color.FromArgb(72, 72, 76), Ink = Color.FromArgb(236, 236, 238), Accent = Color.FromArgb(88, 118, 245);
    bool over;

    public LanguagePicker()
    {
        DropDownStyle = ComboBoxStyle.DropDownList;
        DrawMode = DrawMode.OwnerDrawFixed;
        FlatStyle = FlatStyle.Flat;
        ItemHeight = 24;
        BackColor = Face;
        ForeColor = Ink;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    }

    void Write(Graphics g, string text, Rectangle box)
    {
        bool mirrored = RightToLeft == RightToLeft.Yes;
        TextFormatFlags flags = TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix;
        TextRenderer.DrawText(g, text, Font, box, Ink, flags | (mirrored ? TextFormatFlags.Right | TextFormatFlags.RightToLeft : TextFormatFlags.Left));
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        bool mirrored = RightToLeft == RightToLeft.Yes;
        e.Graphics.Clear(over || DroppedDown ? Hover : Face);
        // Reached with the keyboard it still has to show where one is: a thin edge, not a filled bar.
        using (Pen edge = new Pen(DroppedDown || (Focused && ShowFocusCues) ? Accent : Edge)) e.Graphics.DrawRectangle(edge, 0, 0, Width - 1, Height - 1);
        Write(e.Graphics, Text, new Rectangle(mirrored ? 26 : 8, 0, Width - 34, Height));
        int x = mirrored ? 14 : Width - 15, y = Height / 2;
        e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        using (Pen arrow = new Pen(Ink, 1.6f)) e.Graphics.DrawLines(arrow, new Point[] { new Point(x - 4, y - 2), new Point(x, y + 2), new Point(x + 4, y - 2) });
    }

    protected override void OnDrawItem(DrawItemEventArgs e)
    {
        if (e.Index < 0) return;
        using (Brush back = new SolidBrush((e.State & DrawItemState.Selected) != 0 ? Edge : Face)) e.Graphics.FillRectangle(back, e.Bounds);
        Write(e.Graphics, GetItemText(Items[e.Index]), new Rectangle(e.Bounds.X + 7, e.Bounds.Y, e.Bounds.Width - 14, e.Bounds.Height));
    }

    protected override void OnMouseEnter(EventArgs e) { over = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { over = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnDropDown(EventArgs e) { base.OnDropDown(e); Invalidate(); }
    protected override void OnDropDownClosed(EventArgs e) { base.OnDropDownClosed(e); Invalidate(); }
    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); Invalidate(); }
    protected override void OnSelectedIndexChanged(EventArgs e) { base.OnSelectedIndexChanged(e); Invalidate(); }
}

class Guide : Form
{
    static readonly Color Back = Color.FromArgb(27, 27, 28), Card = Color.FromArgb(36, 36, 37), Ink = Color.FromArgb(236, 236, 238), Quiet = Color.FromArgb(155, 155, 161), Accent = Color.FromArgb(88, 118, 245), Good = Color.FromArgb(76, 203, 143), Bad = Color.FromArgb(224, 165, 68);
    /// repository.json beside the program says whether this copy's chat may run the person's own Claude Code.
    static readonly bool OwnClaudeCode = ReadOwn();
    static bool ReadOwn()
    {
        try { return Regex.IsMatch(File.ReadAllText(Path.Combine(Program.Root, "repository.json")), "\"inChatClaudeCode\":\\s*true"); } catch (IOException) { return false; }
    }
    /// strings.json, inside this program: the same 22 languages as the panel.
    static readonly Dictionary<string, Dictionary<string, string>> Languages = ReadLanguages();
    static readonly string[,] Names = { { "en", "English" }, { "ar", "العربية" }, { "bn", "বাংলা" }, { "de", "Deutsch" }, { "es", "Español" }, { "fa", "فارسی" }, { "fr", "Français" }, { "hi", "हिन्दी" }, { "id", "Bahasa Indonesia" }, { "it", "Italiano" }, { "ja", "日本語" }, { "ko", "한국어" }, { "nl", "Nederlands" }, { "pl", "Polski" }, { "pt", "Português" }, { "ru", "Русский" }, { "th", "ไทย" }, { "tr", "Türkçe" }, { "ur", "اردو" }, { "vi", "Tiếng Việt" }, { "zh-Hans", "简体中文" }, { "zh-Hant", "繁體中文" } };
    static Dictionary<string, Dictionary<string, string>> ReadLanguages()
    {
        using (StreamReader reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("strings.json")))
            return new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Dictionary<string, Dictionary<string, string>>>(reader.ReadToEnd());
    }

    static string ChoiceFile { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VibeEditor\\help-language.txt"); } }
    /// What was chosen here before, else Windows' language, else English.
    static string FirstLanguage()
    {
        try { string chosen = File.ReadAllText(ChoiceFile).Trim(); if (Languages.ContainsKey(chosen)) return chosen; } catch (Exception) { }
        System.Globalization.CultureInfo culture = System.Globalization.CultureInfo.CurrentUICulture;
        string code = culture.TwoLetterISOLanguageName;
        if (code == "zh") code = Regex.IsMatch(culture.Name, "Hant|TW|HK|MO") ? "zh-Hant" : "zh-Hans";
        return Languages.ContainsKey(code) ? code : "en";
    }

    string language;
    bool rightToLeft, shortcutAdded;
    string T(string key)
    {
        string text;
        return Languages[language].TryGetValue(key, out text) ? text : Languages["en"][key];
    }

    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    Label[] states = new Label[4];

    public Guide() : this(FirstLanguage()) { }
    public Guide(string first)
    {
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScaleDimensions = new SizeF(96, 96);
        Text = "Vibe Editor";
        BackColor = Back;
        ForeColor = Ink;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(600, 690);
        try { Icon = new Icon(Path.Combine(Program.Root, "icon.ico")); } catch (Exception) { }
        Build(first);
        timer.Interval = 3000;
        timer.Tick += delegate { Refresh(false); };
        timer.Start();
    }

    Label Say(string what, int y, int height, float size, FontStyle style, Color colour, int x, int width)
    {
        Label label = new Label();
        label.Text = what;
        label.Font = new Font("Segoe UI", size, style);
        label.ForeColor = colour;
        label.UseMnemonic = false;
        label.RightToLeft = rightToLeft ? RightToLeft.Yes : RightToLeft.No;
        label.SetBounds(rightToLeft ? 600 - x - width : x, y, width, height);
        Controls.Add(label);
        return label;
    }

    /// A text of any length; answers where the next one may start.
    int Flow(string what, int y, float size, FontStyle style, Color colour)
    {
        Label label = Say(what, y, 10, size, style, colour, 24, 552);
        label.Height = label.GetPreferredSize(new Size(552, 0)).Height + 2;
        return y + label.Height;
    }

    Button Act(string what, int x, int y, int width, bool strong, EventHandler action)
    {
        Button button = new Button();
        button.Text = what;
        button.RightToLeft = rightToLeft ? RightToLeft.Yes : RightToLeft.No;
        button.Font = new Font("Segoe UI", 9f, FontStyle.Bold);
        button.FlatStyle = FlatStyle.Flat;
        button.FlatAppearance.BorderSize = 0;
        button.BackColor = strong ? Accent : Color.FromArgb(56, 56, 59);
        button.ForeColor = Color.White;
        button.SetBounds(rightToLeft ? 600 - x - width : x, y, width, 46);
        button.Click += action;
        Controls.Add(button);
        return button;
    }

    void Build(string code)
    {
        language = code;
        rightToLeft = code == "ar" || code == "fa" || code == "ur";
        SuspendLayout();
        Controls.Clear();
        Say("Vibe Editor", 18, 36, 18, FontStyle.Bold, Ink, 24, 360);
        Say(T("tagline"), 54, 36, 10, FontStyle.Regular, Quiet, 24, 360);
        ComboBox picker = new LanguagePicker();
        picker.Font = new Font("Segoe UI", 10f);
        picker.AccessibleName = T("language");
        picker.MaxDropDownItems = 22;
        for (int i = 0; i < Names.GetLength(0); i++)
        {
            picker.Items.Add(Names[i, 1]);
            if (Names[i, 0] == code) picker.SelectedIndex = i;
        }
        picker.RightToLeft = rightToLeft ? RightToLeft.Yes : RightToLeft.No;
        picker.SetBounds(rightToLeft ? 24 : 406, 24, 170, 28);
        picker.SelectionChangeCommitted += delegate
        {
            string chosen = Names[picker.SelectedIndex, 0];
            try { Directory.CreateDirectory(Path.GetDirectoryName(ChoiceFile)); File.WriteAllText(ChoiceFile, chosen); } catch (Exception) { }
            BeginInvoke((MethodInvoker)delegate { Build(chosen); });
        };
        Controls.Add(picker);
        for (int i = 0; i < 4; i++) states[i] = Say("", 96 + i * 26, 24, 10, FontStyle.Regular, Quiet, 24, 552);
        int y = Flow(T("startTitle"), 214, 12, FontStyle.Bold, Ink) + 4;
        y = Flow(T("startText"), y, 10, FontStyle.Regular, Ink) + 18;
        y = Flow(T("claudeTitle"), y, 12, FontStyle.Bold, Ink) + 4;
        y = Flow(OwnClaudeCode ? T("claudeOwn") : T("claudeKey"), y, 10, FontStyle.Regular, Ink) + 20;
        Act(T("openPremiere"), 24, y, 176, true, delegate { OpenPremiere(); });
        Act(T("getCode"), 212, y, 176, false, delegate { Open("https://code.claude.com/docs/en/quickstart"); });
        Button shortcut = Act(T(shortcutAdded ? "shortcutDone" : "shortcut"), 400, y, 176, false, null);
        shortcut.Enabled = !shortcutAdded;
        shortcut.Click += delegate { if (AddShortcut()) { shortcutAdded = true; shortcut.Text = T("shortcutDone"); shortcut.Enabled = false; } };
        y = Flow(T("copy"), y + 60, 9, FontStyle.Regular, Bad);
        ClientSize = new Size(ClientSize.Width, y + 18);
        ResumeLayout();
        Refresh(true);
    }

    void Refresh(bool all)
    {
        if (all)
        {
            State(0, PremierePath() != null, T("premiere"), null);
            string panel = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Adobe\\CEP\\extensions\\com.vibeeditor.cep\\CSXS\\manifest.xml");
            State(1, File.Exists(panel), T("panel"), null);
            State(2, HasClaudeCode(), T("code"), null);
        }
        ThreadPool.QueueUserWorkItem(delegate
        {
            bool running = IsRunning();
            try { BeginInvoke((MethodInvoker)delegate { State(3, running, T("running"), T("notRunning")); }); } catch (InvalidOperationException) { }
        });
    }

    void State(int at, bool good, string what, string otherwise)
    {
        states[at].Text = (good ? "✓  " : otherwise == null ? "✕  " : "•  ") + (good || otherwise == null ? what : otherwise);
        states[at].ForeColor = good ? Good : otherwise == null ? Bad : Quiet;
    }

    static bool IsRunning()
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:47600/health");
            request.Proxy = null;
            request.Timeout = 1500;
            using (WebResponse response = request.GetResponse())
            using (StreamReader reader = new StreamReader(response.GetResponseStream())) return reader.ReadToEnd().Contains("vibe-bridge");
        }
        catch (WebException) { return false; }
    }

    static bool HasClaudeCode()
    {
        string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        foreach (string folder in (Environment.GetEnvironmentVariable("PATH") + ";" + Path.Combine(home, ".local\\bin")).Split(';'))
        {
            try
            {
                if (folder.Trim() == "") continue;
                if (File.Exists(Path.Combine(folder.Trim(), "claude.exe")) || File.Exists(Path.Combine(folder.Trim(), "node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"))) return true;
            }
            catch (ArgumentException) { }
        }
        return false;
    }

    /// The program Windows opens Premiere projects with.
    static string PremierePath()
    {
        using (RegistryKey kind = Registry.ClassesRoot.OpenSubKey(".prproj"))
        {
            string id = kind == null ? null : kind.GetValue("") as string;
            if (String.IsNullOrEmpty(id)) return null;
            using (RegistryKey command = Registry.ClassesRoot.OpenSubKey(id + "\\shell\\open\\command"))
            {
                Match match = Regex.Match(command == null ? "" : command.GetValue("") as string ?? "", "^\"([^\"]+Premiere Pro[^\"]*\\.exe)\"", RegexOptions.IgnoreCase);
                return match.Success && File.Exists(match.Groups[1].Value) ? match.Groups[1].Value : null;
            }
        }
    }

    void OpenPremiere()
    {
        string path = PremierePath();
        if (path != null) Open(path);
        else MessageBox.Show(this, T("noPremiere"), "Vibe Editor");
    }

    static void Open(string what)
    {
        try { Process.Start(what); } catch (System.ComponentModel.Win32Exception) { }
    }

    static bool AddShortcut()
    {
        try
        {
            object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Vibe Editor.lnk");
            object link = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { file });
            link.GetType().InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { Assembly.GetExecutingAssembly().Location });
            link.GetType().InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { Program.Root });
            link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
            return true;
        }
        catch (Exception) { return false; }
    }

    /// For checking the window without clicking through it:  --guide-to picture.png [ar]
    public static int SavePicture(string[] args)
    {
        using (Guide guide = new Guide(args.Length > 2 ? args[2] : "en"))
        {
            guide.ShowInTaskbar = false;
            guide.StartPosition = FormStartPosition.Manual;
            guide.Location = new Point(-4000, 0);
            guide.Show();
            for (int i = 0; i < 20; i++) { Application.DoEvents(); Thread.Sleep(100); }
            using (Bitmap picture = new Bitmap(guide.Width, guide.Height))
            {
                guide.DrawToBitmap(picture, new Rectangle(Point.Empty, guide.Size));
                picture.Save(args[1]);
            }
        }
        return 0;
    }
}
