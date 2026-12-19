using System;
using System.Globalization;
using System.Speech.Recognition;

public static class VoxWakeHost
{
    public static void Run(string grammarPath)
    {
        SpeechRecognitionEngine engine = new SpeechRecognitionEngine(new CultureInfo("en-US"));
        engine.SetInputToDefaultAudioDevice();
        engine.EndSilenceTimeout = TimeSpan.FromMilliseconds(80);
        engine.EndSilenceTimeoutAmbiguous = TimeSpan.FromMilliseconds(120);
        engine.InitialSilenceTimeout = TimeSpan.FromSeconds(8);
        engine.BabbleTimeout = TimeSpan.FromSeconds(2);
        Grammar grammar = new Grammar(grammarPath);
        engine.LoadGrammar(grammar);

        bool paused = false;
        object gate = new object();

        engine.SpeechRecognitionRejected += delegate(object sender, SpeechRecognitionRejectedEventArgs e)
        {
            string text = e != null && e.Result != null ? (e.Result.Text ?? string.Empty).Trim().ToLowerInvariant() : string.Empty;
            float conf = e != null && e.Result != null ? e.Result.Confidence : 0f;
            if (IsWakePhrase(text))
            {
                lock (gate)
                {
                    if (paused) return;
                }
                Console.Out.WriteLine("WAKE\t" + text + "\t" + conf.ToString("0.00", CultureInfo.InvariantCulture));
                Console.Out.Flush();
                return;
            }
            Console.Out.WriteLine("REJECT\t" + text + "\t" + conf.ToString("0.00", CultureInfo.InvariantCulture));
            Console.Out.Flush();
        };
        engine.SpeechRecognized += delegate(object sender, SpeechRecognizedEventArgs e)
        {
            if (e == null || e.Result == null) return;
            lock (gate)
            {
                if (paused) return;
            }
            string text = (e.Result.Text ?? string.Empty).Trim().ToLowerInvariant();
            string conf = e.Result.Confidence.ToString("0.00", CultureInfo.InvariantCulture);
            if (text.Length == 0)
            {
                Console.Out.WriteLine("REJECT\t" + text + "\t" + conf);
                Console.Out.Flush();
                return;
            }
            Console.Out.WriteLine("WAKE\t" + text + "\t" + conf);
            Console.Out.Flush();
        };

        engine.RecognizeAsync(RecognizeMode.Multiple);
        Console.Out.WriteLine("READY");
        Console.Out.Flush();

        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            string cmd = line.Trim().ToUpperInvariant();
            if (cmd == "QUIT") break;
            if (cmd == "PAUSE")
            {
                lock (gate) { paused = true; }
                try { engine.RecognizeAsyncCancel(); } catch { }
                try { engine.SetInputToNull(); } catch { }
                Console.Out.WriteLine("PAUSED");
                Console.Out.Flush();
            }
            else if (cmd == "RESUME")
            {
                try { engine.SetInputToDefaultAudioDevice(); } catch { }
                try { engine.RecognizeAsync(RecognizeMode.Multiple); } catch { }
                lock (gate) { paused = false; }
                Console.Out.WriteLine("RESUMED");
                Console.Out.Flush();
            }
        }

        try { engine.RecognizeAsyncCancel(); } catch { }
        engine.Dispose();
    }

    static bool IsWakePhrase(string text)
    {
        if (string.IsNullOrEmpty(text)) return false;
        return text == "voxdev" || text == "vox dev" || text == "hey voxdev" || text == "hey vox dev" || text == "hey vox";
    }
}
