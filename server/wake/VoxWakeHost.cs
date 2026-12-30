using System;
using System.Globalization;
using System.IO;
using System.Speech.Recognition;
using System.Text;

public static class VoxWakeHost
{
    public static void Run(string grammarPath)
    {
        SpeechRecognitionEngine engine = new SpeechRecognitionEngine(new CultureInfo("en-US"));
        engine.SetInputToDefaultAudioDevice();
        engine.EndSilenceTimeout = TimeSpan.FromMilliseconds(50);
        engine.EndSilenceTimeoutAmbiguous = TimeSpan.FromMilliseconds(80);
        engine.InitialSilenceTimeout = TimeSpan.FromSeconds(8);
        engine.BabbleTimeout = TimeSpan.FromSeconds(1);
        try { engine.UpdateRecognizerSetting("CFGConfidenceRejectionThreshold", 86); } catch { }

        Grammar wakeGrammar = new Grammar(grammarPath);
        wakeGrammar.Name = "wake";
        engine.LoadGrammar(wakeGrammar);

        string stopPath = Path.Combine(Path.GetDirectoryName(grammarPath) ?? string.Empty, "stop.grxml");
        Grammar stopGrammar = null;
        if (File.Exists(stopPath))
        {
            stopGrammar = new Grammar(stopPath);
            stopGrammar.Name = "stop";
            engine.LoadGrammar(stopGrammar);
            stopGrammar.Enabled = false;
        }

        bool paused = false;
        bool stopMode = false;
        object gate = new object();
        DateTime acceptAfter = DateTime.UtcNow.AddMilliseconds(250);

        engine.SpeechRecognitionRejected += delegate(object sender, SpeechRecognitionRejectedEventArgs e)
        {
            string text = e != null && e.Result != null ? (e.Result.Text ?? string.Empty) : string.Empty;
            float confidence = e != null && e.Result != null ? e.Result.Confidence : 0f;
            string grammar = e != null && e.Result != null && e.Result.Grammar != null ? (e.Result.Grammar.Name ?? string.Empty) : string.Empty;
            int durationMs = DurationMs(e != null ? e.Result : null);
            bool isPaused;
            lock (gate) { isPaused = paused; }
            if (isPaused) return;
            HandleHeard(e != null ? e.Result : null, text, confidence, true, false, grammar, durationMs, acceptAfter);
        };
        engine.SpeechRecognized += delegate(object sender, SpeechRecognizedEventArgs e)
        {
            if (e == null || e.Result == null) return;
            bool isPaused;
            bool inStopMode;
            DateTime readyAt;
            lock (gate)
            {
                isPaused = paused;
                inStopMode = stopMode;
                readyAt = acceptAfter;
            }
            if (isPaused) return;
            string grammar = e.Result.Grammar != null ? (e.Result.Grammar.Name ?? string.Empty) : string.Empty;
            HandleHeard(e.Result, e.Result.Text ?? string.Empty, e.Result.Confidence, false, inStopMode, grammar, DurationMs(e.Result), readyAt);
        };
        engine.SpeechHypothesized += delegate(object sender, SpeechHypothesizedEventArgs e)
        {
            if (e == null || e.Result == null) return;
            bool isPaused;
            bool inStopMode;
            lock (gate)
            {
                isPaused = paused;
                inStopMode = stopMode;
            }
            if (isPaused || inStopMode) return;
            string text = Normalize(e.Result.Text ?? string.Empty);
            float confidence = e.Result.Confidence;
            if (!IsWakePhrase(text) || confidence < 0.96f) return;
            WriteLine("HEARD\twake-early\t" + text + "\t" + confidence.ToString("0.00", CultureInfo.InvariantCulture) + "\tok");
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
                try { wakeGrammar.Enabled = false; } catch { }
                try { if (stopGrammar != null) stopGrammar.Enabled = false; } catch { }
                try { engine.RecognizeAsyncCancel(); } catch { }
                try { engine.SetInputToNull(); } catch { }
                Console.Out.WriteLine("PAUSED");
                Console.Out.Flush();
            }
            else if (cmd == "RESUME")
            {
                try { wakeGrammar.Enabled = true; } catch { }
                try { engine.SetInputToDefaultAudioDevice(); } catch { }
                try { engine.RecognizeAsync(RecognizeMode.Multiple); } catch { }
                lock (gate)
                {
                    paused = false;
                    acceptAfter = DateTime.UtcNow.AddMilliseconds(250);
                }
                Console.Out.WriteLine("RESUMED");
                Console.Out.Flush();
            }
            else if (cmd == "STOPMODE")
            {
                lock (gate) { stopMode = true; paused = false; }
                try { wakeGrammar.Enabled = false; } catch { }
                try { if (stopGrammar != null) stopGrammar.Enabled = true; } catch { }
                try { engine.SetInputToDefaultAudioDevice(); } catch { }
                try { engine.RecognizeAsync(RecognizeMode.Multiple); } catch { }
                Console.Out.WriteLine("STOPMODE");
                Console.Out.Flush();
            }
            else if (cmd == "WAKEMODE")
            {
                lock (gate) { stopMode = false; }
                try { if (stopGrammar != null) stopGrammar.Enabled = false; } catch { }
                try { wakeGrammar.Enabled = true; } catch { }
                Console.Out.WriteLine("WAKEMODE");
                Console.Out.Flush();
            }
        }

        try { engine.RecognizeAsyncCancel(); } catch { }
        engine.Dispose();
    }

    static void HandleHeard(RecognitionResult result, string raw, float confidence, bool rejected, bool inStopMode, string grammar, int durationMs, DateTime acceptAfter)
    {
        string text = Normalize(raw);
        string conf = confidence.ToString("0.00", CultureInfo.InvariantCulture);
        WriteLine("HEARD\t" + grammar + "\t" + text + "\t" + conf + "\t" + (rejected ? "rejected" : "ok") + "\t" + durationMs.ToString(CultureInfo.InvariantCulture));
        if (rejected || string.IsNullOrEmpty(text))
        {
            WriteLine("REJECT\t" + text + "\t" + conf);
            return;
        }
        if (inStopMode)
        {
            if (!IsStopPhrase(text) || confidence < 0.55f)
            {
                WriteLine("REJECT\t" + text + "\t" + conf);
                return;
            }
            WriteLine("STOP\t" + text + "\t" + conf);
            return;
        }
        bool fromWakeGrammar = string.Equals(grammar, "wake", StringComparison.OrdinalIgnoreCase);
        bool durationOk = durationMs < 0 || (durationMs >= 280 && durationMs <= 4500);
        bool cooledDown = DateTime.UtcNow >= acceptAfter;
        if (!fromWakeGrammar || !IsWakePhrase(text) || confidence < 0.90f || !durationOk || !cooledDown)
        {
            WriteLine("REJECT\t" + text + "\t" + conf);
            return;
        }
        if (!WordsMatchVoxdev(result) || !HasSpeechEnergy(result))
        {
            WriteLine("REJECT\t" + text + "\t" + conf);
            return;
        }
        string wavPath = WriteCandidateWav(result);
        if (string.IsNullOrEmpty(wavPath))
        {
            WriteLine("REJECT\t" + text + "\t" + conf);
            return;
        }
        WriteLine("WAKE\t" + text + "\t" + conf + "\t" + wavPath);
    }

    static bool WordsMatchVoxdev(RecognitionResult result)
    {
        if (result == null || result.Words == null || result.Words.Count == 0) return true;
        if (result.Words.Count == 1)
        {
            string word = Normalize(result.Words[0].Text ?? string.Empty);
            return word == "voxdev" && result.Words[0].Confidence >= 0.70f;
        }
        if (result.Words.Count == 2)
        {
            string first = Normalize(result.Words[0].Text ?? string.Empty);
            string second = Normalize(result.Words[1].Text ?? string.Empty);
            return first == "vox" && second == "dev" && result.Words[0].Confidence >= 0.68f && result.Words[1].Confidence >= 0.68f;
        }
        return false;
    }

    static bool HasSpeechEnergy(RecognitionResult result)
    {
        if (result == null || result.Audio == null) return false;
        try
        {
            using (MemoryStream stream = new MemoryStream())
            {
                result.Audio.WriteToAudioStream(stream);
                byte[] data = stream.ToArray();
                if (data.Length < 800) return false;
                double sumSquares = 0;
                int samples = 0;
                int peak = 0;
                for (int i = 0; i + 1 < data.Length; i += 2)
                {
                    short sample = (short)(data[i] | (data[i + 1] << 8));
                    int abs = sample < 0 ? -sample : sample;
                    if (abs > peak) peak = abs;
                    sumSquares += (double)sample * (double)sample;
                    samples += 1;
                }
                if (samples == 0) return false;
                double rms = Math.Sqrt(sumSquares / samples);
                return peak >= 900 && rms >= 180;
            }
        }
        catch
        {
            return false;
        }
    }

    static string WriteCandidateWav(RecognitionResult result)
    {
        if (result == null || result.Audio == null) return string.Empty;
        try
        {
            string path = Path.Combine(Path.GetTempPath(), "voxdev-wake-candidate.wav");
            using (FileStream stream = File.Create(path))
            {
                result.Audio.WriteToWaveStream(stream);
            }
            return path;
        }
        catch
        {
            return string.Empty;
        }
    }

    static int DurationMs(RecognitionResult result)
    {
        if (result == null || result.Audio == null) return -1;
        try { return (int)Math.Round(result.Audio.Duration.TotalMilliseconds); }
        catch { return -1; }
    }

    static string Normalize(string text)
    {
        if (string.IsNullOrEmpty(text)) return string.Empty;
        StringBuilder builder = new StringBuilder(text.Length);
        bool space = false;
        string lower = text.Trim().ToLowerInvariant();
        for (int i = 0; i < lower.Length; i++)
        {
            char c = lower[i];
            if (c >= 'a' && c <= 'z')
            {
                builder.Append(c);
                space = false;
            }
            else if (!space && builder.Length > 0)
            {
                builder.Append(' ');
                space = true;
            }
        }
        return builder.ToString().Trim();
    }

    static void WriteLine(string line)
    {
        Console.Out.WriteLine(line);
        Console.Out.Flush();
    }

    static bool IsWakePhrase(string text)
    {
        return text == "voxdev" || text == "vox dev";
    }

    static bool IsStopPhrase(string text)
    {
        return text == "stop" || text == "stop it" || text == "stop now" || text == "stop please" || text == "please stop" || text == "stop voxdev" || text == "stop vox dev" || text == "voxdev stop" || text == "vox dev stop";
    }
}
