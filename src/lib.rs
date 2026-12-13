//! Figur: eine gezeichnete Figur, die Antworten am PC mitspricht.
//!
//! Das Modul zeichnet und spricht nicht. Es nennt dem Host in seiner Ansicht eine Figur (Art `figur`, Ansicht 8),
//! zeigt den Stand und haelt die Schalter, die ein Mensch braucht: an/aus, Still, Lautstaerke. Stimme, Lippenbild
//! und Zeichner gehoeren dem Host; der Quelltext des Zeichners liegt in diesem Repo unter `zeichner/`.
//!
//! Gebaut mit dem JHMOD-SDK (Crate `jhmod-modul`, ab 5.2):
//!
//!   cargo test
//!   cargo build --release --target wasm32-unknown-unknown

use jhmod_modul::ansicht::{auswahl, gruppe, hinweis, knopf, schalter, text, Ansicht, Knopf, Ton};
use jhmod_modul::figur::{self, Figurstand, Zustand};
use jhmod_modul::{jhmod_ki, jhmod_modul, json, werkbank, werkzeug, Antwort, Ereignis, Modul, Value};

// KI-Karte: wann und wie eine KI das Modul nutzt (jhmod.json, Feld ki, und ki.md). Sie gibt keine Rechte.
jhmod_ki!("../ki.md");

/// Stimmungen und Gesten, dieselbe Datei, die der Zeichner liest.
const STIMMUNGEN: &str = include_str!("../daten/stimmungen.json");

/// Stufen der Lautstaerke in der Ansicht: Wert in Prozent und Wort.
const LAUT: [(&str, &str); 4] = [("30", "Leise"), ("60", "Mittel"), ("80", "Laut"), ("100", "Sehr laut")];

/// Was der Host mit `figur_stand` meldet.
#[derive(Debug, Clone, PartialEq)]
struct Stand {
    an: bool,
    /// `bereit` heisst: es fehlt nichts. Alles andere erklaert `text`.
    bereit: bool,
    text: String,
    naechster: Option<String>,
    lautstaerke: u8,
}

impl Stand {
    fn aus(v: &Value) -> Option<Stand> {
        Some(Stand {
            an: v.get("an")?.as_bool()?,
            bereit: v.get("lage").and_then(Value::as_str) == Some("bereit"),
            text: v.get("text").and_then(Value::as_str).unwrap_or("").to_string(),
            naechster: v.get("naechster").and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string),
            lautstaerke: v.get("lautstaerke").and_then(Value::as_u64).map_or(80, |n| n.min(100) as u8),
        })
    }
}

/// Zustand des Moduls. Er bleibt ueber alle Ereignisse einer Sitzung erhalten.
#[derive(Debug)]
pub struct Figur {
    /// Hoechste Fassung der Ansicht, die der Host zeichnet (Ereignis `schirm`); 0, solange er sie nicht nennt.
    schirm: u32,
    stand: Option<Stand>,
    meldung: Option<(Ton, String)>,
    /// Letzte Meldung des Hosts ueber die gezeichnete Figur.
    gezeichnet: Option<(Zustand, String)>,
    stimmung: String,
    geste: Option<String>,
    probe_offen: bool,
    /// (Name, Titel) aus `daten/stimmungen.json`.
    stimmungen: Vec<(String, String)>,
    gesten: Vec<(String, String)>,
}

fn tafel(v: &Value, feld: &str) -> Vec<(String, String)> {
    v.get(feld)
        .and_then(Value::as_object)
        .map(|o| {
            o.iter()
                .filter(|(n, _)| figur::name_gueltig(n))
                .map(|(n, e)| (n.clone(), e.get("titel").and_then(Value::as_str).unwrap_or(n).to_string()))
                .collect()
        })
        .unwrap_or_default()
}

impl Default for Figur {
    fn default() -> Self {
        let daten: Value = STIMMUNGEN.parse().unwrap_or(Value::Null);
        Figur {
            schirm: 0,
            stand: None,
            meldung: None,
            gezeichnet: None,
            stimmung: figur::NEUTRAL.to_string(),
            geste: None,
            probe_offen: false,
            stimmungen: tafel(&daten, "stimmungen"),
            gesten: tafel(&daten, "gesten"),
        }
    }
}

impl Figur {
    fn rufe(&mut self, name: &str, args: Value) -> Option<Value> {
        match werkzeug(name, &args) {
            Antwort::Ok(v) => {
                self.meldung = None;
                Some(v)
            }
            Antwort::Abgewiesen { message, next, .. } => {
                self.meldung = Some((Ton::Warnung, next.map_or(message.clone(), |n| format!("{message} – {n}"))));
                None
            }
            Antwort::Fehler(f) => {
                self.meldung =
                    Some((Ton::Fehler, format!("Der Host antwortet nicht: {f}. Versuch es gleich noch einmal.")));
                None
            }
        }
    }

    fn laden(&mut self) {
        if let Some(v) = self.rufe("figur_stand", json!({})) {
            self.stand = Stand::aus(&v);
            if self.stand.is_none() {
                self.meldung =
                    Some((Ton::Fehler, "Der Host meldet einen Stand, den dieses Modul nicht lesen kann.".into()));
            }
        }
    }

    fn einstellen(&mut self, args: Value) {
        if let Some(v) = self.rufe("figur_einstellen", args) {
            // Der Host antwortet mit dem neuen Stand; aeltere Hosts nur mit ok, dann nachlesen.
            match Stand::aus(&v) {
                Some(s) => self.stand = Some(s),
                None => self.laden(),
            }
        }
    }

    fn an(&self) -> bool {
        self.stand.as_ref().is_some_and(|s| s.an)
    }
}

impl Modul for Figur {
    fn ereignis(&mut self, e: Ereignis) {
        if let Some(f) = werkbank::schirm(&e) {
            self.schirm = f;
            return;
        }
        if let Some(s) = Figurstand::aus(&e) {
            self.gezeichnet = Some((s.zustand, s.grund.chars().take(200).collect()));
            return;
        }
        match e {
            Ereignis::Start => self.laden(),
            Ereignis::Takt => {
                self.geste = None;
                // Solange etwas fehlt oder laedt, nachsehen; sonst Ruhe.
                if self.stand.as_ref().is_none_or(|s| s.an && !s.bereit) {
                    self.laden();
                }
            }
            Ereignis::Eingabe { id, wert } if id == "an" => {
                if let Some(an) = wert.as_bool() {
                    self.gezeichnet = None;
                    self.einstellen(json!({ "an": an }));
                }
            }
            Ereignis::Eingabe { id, wert } if id == "laut" => {
                if let Some(n) = wert.as_str().and_then(|s| s.parse::<u8>().ok()).filter(|n| *n <= 100) {
                    self.einstellen(json!({ "lautstaerke": n }));
                }
            }
            Ereignis::Eingabe { id, wert } if id == "stimmung" => {
                let name = wert.as_str().unwrap_or("");
                // Unbekanntes wird neutral, wie beim Zeichner.
                self.stimmung = if self.stimmungen.iter().any(|(n, _)| n == name) {
                    name.to_string()
                } else {
                    figur::NEUTRAL.to_string()
                };
                self.geste = None;
            }
            Ereignis::Knopf { id } if id == "still" => {
                if self.rufe("figur_still", json!({})).is_some() {
                    self.meldung = Some((Ton::Ok, "Still. Stimme und Figur haben angehalten.".into()));
                }
            }
            Ereignis::Knopf { id } if id == "neu" => self.laden(),
            Ereignis::Knopf { id } if id == "probe" => self.probe_offen = !self.probe_offen,
            Ereignis::Knopf { id } => {
                if let Some(name) = id.strip_prefix("geste:") {
                    self.geste = self.gesten.iter().any(|(n, _)| n == name).then(|| name.to_string());
                }
            }
            _ => {}
        }
    }

    fn ansicht(&self) -> Ansicht {
        let mut a = Ansicht::neu("Figur");
        let an = self.an();
        a.leiste.push(schalter("an", "Figur an", an));
        a.leiste.push(knopf("still", "Still").hilfe("Hält Stimme und Figur sofort an").aus(!an).wert());

        if let Some((ton, t)) = &self.meldung {
            a.inhalt.push(hinweis(t.clone(), *ton, Some(&knopf("neu", "Neu laden"))));
        }
        let Some(stand) = &self.stand else {
            if self.meldung.is_none() {
                a.inhalt.push(text("Der Stand wird geladen …", Ton::Gedaempft));
            }
            return a;
        };
        if !stand.an {
            a.inhalt.push(text(
                "Die Figur ist aus. Mit „Figur an“ erscheint sie hier und spricht die Antworten am PC mit. \
                 Solange sie aus ist, läuft dafür nichts und es wird nichts geladen.",
                Ton::Gedaempft,
            ));
            return a;
        }

        if self.schirm >= figur::FASSUNG {
            let mut f = figur::figur("fig", "Gezeichnete Figur, die mitspricht").stimmung(&self.stimmung);
            if let Some(g) = &self.geste {
                f = f.geste(g);
            }
            a.inhalt.push(f.wert());
        } else {
            a.inhalt.push(hinweis(
                "Dieses Programm kann die Figur noch nicht zeichnen. Die Stimme läuft ohne sie. \
                 Nach dem nächsten Update des Programms erscheint die Figur hier.",
                Ton::Info,
                None,
            ));
        }

        if !stand.bereit {
            let t = match &stand.naechster {
                Some(n) => format!("{} Nächster Schritt: {n}", stand.text),
                None => stand.text.clone(),
            };
            a.inhalt.push(hinweis(t, Ton::Warnung, Some(&knopf("neu", "Neu prüfen"))));
        } else if !stand.text.is_empty() {
            a.inhalt.push(text(stand.text.clone(), Ton::Gedaempft));
        }
        match &self.gezeichnet {
            Some((Zustand::Ersatz, grund)) => a.inhalt.push(text(
                format!("Vereinfachtes Bild ({grund}). Stimme und Antworten laufen normal."),
                Ton::Gedaempft,
            )),
            Some((Zustand::Fehler, grund)) => a.inhalt.push(hinweis(
                format!("Die Figur lässt sich gerade nicht zeichnen ({grund}). Stimme und Antworten laufen ohne sie weiter."),
                Ton::Warnung,
                None,
            )),
            _ => {}
        }

        let laut =
            LAUT.iter().min_by_key(|(w, _)| w.parse::<i32>().unwrap_or(0).abs_diff(i32::from(stand.lautstaerke)));
        a.inhalt.push(auswahl("laut", "Lautstärke", laut.map_or("80", |(w, _)| w), &LAUT));

        let mut kinder = Vec::new();
        if self.probe_offen {
            let optionen: Vec<(&str, &str)> = self.stimmungen.iter().map(|(n, t)| (n.as_str(), t.as_str())).collect();
            kinder.push(text(
                "Nur zum Ansehen: Im Gespräch wählt die Figur ihre Stimmung selbst, passend zur Antwort.",
                Ton::Gedaempft,
            ));
            kinder.push(auswahl("stimmung", "Stimmung", self.stimmung.clone(), &optionen));
        }
        let gesten: Vec<Knopf> = if self.probe_offen {
            self.gesten.iter().map(|(n, t)| knopf(format!("geste:{n}"), t.clone())).collect()
        } else {
            Vec::new()
        };
        a.inhalt.push(gruppe("probe", "Ausprobieren", !self.probe_offen, None, &gesten, kinder));
        a
    }
}

jhmod_modul!(Figur, Figur::default(), abi = 5);

#[cfg(test)]
mod tests;
