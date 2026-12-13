//! Angepasste Figur: Werte auf einer Grundfigur (`format/FIGUR.md`): Gesichtsform, Haare, Kleidung, Farben, Koerperbau.
//!
//! Dieses Modul prueft eine solche Beschreibung genauso wie `pruefer/werte.mjs`; beide lesen
//! `daten/figur-grenzen.json` und werden gegen `format/figur-beispiele.json` getestet. Hier steht keine Grenze und
//! keine Liste: alles kommt aus der Datendatei. Eine Beschreibung ist Daten und wird nie ausgefuehrt.

use jhmod_modul::{json, Value};
use regex_lite::Regex;

/// Grenzen und Listen, dieselbe Datei, die der Pruefer liest.
const GRENZEN: &str = include_str!("../daten/figur-grenzen.json");

pub const FORMAT: &str = "jhmod-figur-werte";
pub const FASSUNG: u64 = 1;
const FELDER: [&str; 10] =
    ["format", "fassung", "id", "titel", "basiert_auf", "regler", "haare", "kleidung", "farben", "angaben"];

/// Paare aus Wert und Wort fuer eine Auswahl der Ansicht.
pub type Paare = Vec<(String, String)>;

/// Eine Abweisung: `code` wie im Pruefer, `stelle` das Feld, `text` ein Satz fuer Menschen.
#[derive(Debug, Clone, PartialEq)]
pub struct Befund {
    pub code: &'static str,
    pub stelle: String,
    pub text: String,
}

/// Die gelesene Datendatei mit den uebersetzten Mustern.
#[derive(Debug)]
pub struct Grenzen {
    /// Abschnitt `werte` der Datei.
    w: Value,
    id: Option<Regex>,
    farbe: Option<Regex>,
    adresse: Vec<Regex>,
    skript: Vec<Regex>,
}

fn muster(v: &Value, ohne_gross_klein: bool) -> Option<Regex> {
    let m = v.as_str()?;
    Regex::new(&if ohne_gross_klein { format!("(?i){m}") } else { m.to_string() }).ok()
}

fn namen(v: &Value) -> Vec<String> {
    v.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default()
}

fn texte(v: &Value) -> Vec<&str> {
    v.as_array().map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default()
}

impl Default for Grenzen {
    fn default() -> Self {
        let v: Value = GRENZEN.parse().unwrap_or(Value::Null);
        let liste = |feld: &str| -> Vec<Regex> {
            v["zeichenkette"][feld]
                .as_array()
                .map(|a| a.iter().filter_map(|m| muster(m, true)).collect())
                .unwrap_or_default()
        };
        Grenzen {
            id: muster(&v["werte"]["idMuster"], false),
            farbe: muster(&v["werte"]["farbMuster"], false),
            adresse: liste("adressMuster"),
            skript: liste("skriptMuster"),
            w: v["werte"].clone(),
        }
    }
}

impl Grenzen {
    fn zahl(&self, feld: &str) -> f64 {
        self.w[feld].as_f64().unwrap_or(0.0)
    }

    fn max(&self, feld: &str) -> usize {
        self.w[feld].as_u64().unwrap_or(0) as usize
    }

    /// Hoechste Zahl gespeicherter Figuren.
    pub fn gespeichert_max(&self) -> usize {
        self.max("gespeichertMax")
    }

    /// Die Grundfigur, auf der eine neue Anpassung liegt.
    pub fn grundfigur(&self) -> &str {
        self.w["grundfiguren"][0].as_str().unwrap_or("")
    }

    /// `(name, titel)` der Gruppen von Reglern, in der Reihenfolge der Datei.
    pub fn gruppen(&self) -> Vec<(String, String)> {
        let o = self.w["gruppen"].as_object();
        o.map(|o| o.iter().map(|(n, t)| (n.clone(), t.as_str().unwrap_or(n).to_string())).collect()).unwrap_or_default()
    }

    /// `(name, titel)` der Regler einer Gruppe.
    pub fn regler(&self, gruppe: &str) -> Vec<(String, String)> {
        let o = self.w["regler"].as_object();
        o.map(|o| {
            o.iter()
                .filter(|(_, r)| r["gruppe"].as_str() == Some(gruppe))
                .map(|(n, r)| (n.clone(), r["titel"].as_str().unwrap_or(n).to_string()))
                .collect()
        })
        .unwrap_or_default()
    }

    /// Die Schritte eines Reglers fuer die Ansicht: `(wert als Text, Wort)`.
    pub fn stufen(&self, regler: &str) -> Vec<(String, String)> {
        let r = &self.w["regler"][regler];
        let wort = |feld: &str| r[feld].as_str().unwrap_or("");
        let stufen = self.w["stufen"].as_array();
        stufen
            .map(|a| {
                a.iter()
                    .filter_map(|s| Some((s["wert"].as_f64()?, s["text"].as_str()?)))
                    .map(|(w, t)| {
                        (w.to_string(), t.replace("{niedrig}", wort("niedrig")).replace("{hoch}", wort("hoch")))
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Der Schritt, der `wert` am naechsten liegt, als Text wie in [`Grenzen::stufen`].
    pub fn naechste_stufe(&self, wert: f64) -> String {
        let stufen = self.w["stufen"].as_array();
        let naechste = stufen.and_then(|a| {
            a.iter().filter_map(|s| s["wert"].as_f64()).min_by(|a, b| (a - wert).abs().total_cmp(&(b - wert).abs()))
        });
        naechste.unwrap_or(0.0).to_string()
    }

    /// `(name, titel)` der Formen von `haare` oder `kleidung`.
    pub fn formen(&self, tafel: &str) -> Vec<(String, String)> {
        let o = self.w[tafel].as_object();
        o.map(|o| o.iter().map(|(n, e)| (n.clone(), e["titel"].as_str().unwrap_or(n).to_string())).collect())
            .unwrap_or_default()
    }

    /// `(name, titel, auswahl)` der Farben, die sich anpassen lassen; `auswahl` ist `(wert, wort)`.
    pub fn farben(&self) -> Vec<(String, String, Paare)> {
        let o = self.w["farben"].as_object();
        o.map(|o| {
            o.iter()
                .map(|(n, f)| {
                    let auswahl = f["auswahl"].as_array().map(|a| {
                        a.iter()
                            .filter_map(|p| Some((p[0].as_str()?.to_string(), p[1].as_str()?.to_string())))
                            .collect()
                    });
                    (n.clone(), f["titel"].as_str().unwrap_or(n).to_string(), auswahl.unwrap_or_default())
                })
                .collect()
        })
        .unwrap_or_default()
    }

    /// Ob `text` wie Programmtext (`skript`) oder wie eine Adresse (`adresse`) aussieht.
    fn text_art(&self, text: &str) -> Option<&'static str> {
        if self.skript.iter().any(|m| m.is_match(text)) {
            Some("skript")
        } else if self.adresse.iter().any(|m| m.is_match(text)) {
            Some("adresse")
        } else {
            None
        }
    }

    /// Eine Kennung aus einem Titel: Kleinbuchstaben, Ziffern und `_`, mit einem Buchstaben vorn.
    pub fn kennung(&self, titel: &str) -> String {
        let mut k = String::new();
        for c in titel.to_lowercase().chars() {
            match c {
                'ä' => k.push('a'),
                'ö' => k.push('o'),
                'ü' => k.push('u'),
                'ß' => k.push_str("ss"),
                c if c.is_ascii_lowercase() || c.is_ascii_digit() => k.push(c),
                _ => k.push('_'),
            }
        }
        while k.contains("__") {
            k = k.replace("__", "_");
        }
        let k = k.trim_matches('_');
        let k =
            if k.chars().next().is_some_and(|c| c.is_ascii_lowercase()) { k.to_string() } else { format!("figur_{k}") };
        let k: String = k.chars().take(32).collect();
        k.trim_end_matches('_').to_string()
    }

    /// Prueft den Text einer angepassten Figur (Groesse, JSON) und dann ihre Form.
    pub fn pruefe_text(&self, text: &str) -> Result<Value, Vec<Befund>> {
        let einer = |code, text: String| vec![Befund { code, stelle: String::new(), text }];
        let max = self.max("dateiMax_bytes");
        if text.len() > max {
            return Err(einer("groesse", format!("Die Beschreibung ist größer als {max} Bytes.")));
        }
        match text.parse::<Value>() {
            Ok(v) => self.pruefe(&v),
            Err(_) => Err(einer("kaputt", "Die Beschreibung ist kein lesbares JSON.".into())),
        }
    }

    /// Prueft eine angepasste Figur. Liefert sie in fester Form (nur bekannte Felder) oder alle Abweisungen.
    pub fn pruefe(&self, v: &Value) -> Result<Value, Vec<Befund>> {
        let mut befunde: Vec<Befund> = Vec::new();
        let mut nein =
            |code: &'static str, stelle: &str, text: String| befunde.push(Befund { code, stelle: stelle.into(), text });
        let Some(o) = v.as_object() else {
            nein("kaputt", "", "Die Beschreibung ist kein Objekt.".into());
            return Err(befunde);
        };
        if v["format"].as_str() != Some(FORMAT) || v["fassung"].as_u64() != Some(FASSUNG) {
            nein("format", "format", format!("Erwartet wird das Format {FORMAT} in Fassung {FASSUNG}."));
            return Err(befunde);
        }
        for k in o.keys().filter(|k| !FELDER.contains(&k.as_str())) {
            nein("feld", k, format!("Das Feld {k} gibt es in diesem Format nicht."));
        }

        let mut text = |wert: &Value, stelle: &str, max: usize, code: &'static str| -> String {
            let t = wert.as_str().unwrap_or("");
            if t.trim().is_empty() || t.chars().count() > max {
                nein(code, stelle, format!("{stelle} muss ein Text mit höchstens {max} Zeichen sein."));
                return String::new();
            }
            match self.text_art(t) {
                Some("adresse") => nein("adresse", stelle, format!("{stelle} darf keine Adresse nennen.")),
                Some(_) => nein("skript", stelle, format!("{stelle} darf keinen Programmtext enthalten.")),
                None => {}
            }
            t.to_string()
        };
        let titel = text(&v["titel"], "titel", self.max("titelMax"), "titel");
        let text_max = self.max("textMax");
        let mut angaben = json!({});
        let angaben_felder = texte(&self.w["angabenFelder"]);
        match v["angaben"].as_object() {
            None => {}
            Some(a) => {
                angaben["herkunft"] = text(&v["angaben"]["herkunft"], "angaben.herkunft", text_max, "angaben").into();
                angaben["lizenz"] = text(&v["angaben"]["lizenz"], "angaben.lizenz", text_max, "angaben").into();
                for k in a.keys().filter(|k| !angaben_felder.contains(&k.as_str())) {
                    nein("feld", &format!("angaben.{k}"), format!("Das Feld angaben.{k} gibt es nicht."));
                }
            }
        }
        if !v["angaben"].is_object() {
            nein("angaben", "angaben", "Es fehlen die Angaben zu Herkunft, Lizenz und Alterseinstufung.".into());
        } else {
            let alter = v["angaben"]["alterseinstufung"].as_str().unwrap_or("");
            let erlaubt = texte(&self.w["alterseinstufungen"]);
            if erlaubt.contains(&alter) {
                angaben["alterseinstufung"] = alter.into();
            } else {
                nein(
                    "angaben",
                    "angaben.alterseinstufung",
                    format!("Die Alterseinstufung ist eine von: {}.", erlaubt.join(", ")),
                );
            }
        }

        let id = v["id"].as_str().filter(|s| self.id.as_ref().is_some_and(|m| m.is_match(s))).unwrap_or("");
        if id.is_empty() {
            nein(
                "id",
                "id",
                "Die Kennung besteht aus Kleinbuchstaben, Ziffern und _, beginnt mit einem Buchstaben und hat höchstens 32 Zeichen."
                    .into(),
            );
        }
        let grund = v["basiert_auf"].as_str().unwrap_or("");
        let grundfiguren = texte(&self.w["grundfiguren"]);
        if !grundfiguren.contains(&grund) {
            nein(
                "grundfigur",
                "basiert_auf",
                format!("Die Grundfigur ist unbekannt. Bekannt: {}.", grundfiguren.join(", ")),
            );
        }

        let (min, max) = (self.zahl("reglerMin"), self.zahl("reglerMax"));
        let mut regler = json!({});
        match &v["regler"] {
            Value::Null => {}
            Value::Object(r) => {
                for (name, x) in r {
                    let stelle = format!("regler.{name}");
                    if self.w["regler"].get(name).is_none() {
                        nein("regler", &stelle, format!("Den Regler {name} gibt es nicht."));
                        continue;
                    }
                    match x.as_f64().filter(|x| x.is_finite() && *x >= min && *x <= max) {
                        Some(x) if x != 0.0 => regler[name.as_str()] = x.into(),
                        Some(_) => {}
                        None => nein("regler", &stelle, format!("Der Regler {name} liegt zwischen {min} und {max}.")),
                    }
                }
            }
            _ => nein("regler", "regler", "regler muss ein Objekt sein.".into()),
        }

        let mut form = |feld: &'static str| -> Option<String> {
            match &v[feld] {
                Value::Null => None,
                Value::String(s) if self.w[feld].get(s).is_some() => Some(s.clone()),
                _ => {
                    nein(feld, feld, format!("Unbekannte Form. Bekannt: {}.", namen(&self.w[feld]).join(", ")));
                    None
                }
            }
        };
        let haare = form("haare");
        let kleidung = form("kleidung");

        let mut farben = json!({});
        match &v["farben"] {
            Value::Null => {}
            Value::Object(f) => {
                for (name, x) in f {
                    let stelle = format!("farben.{name}");
                    if self.w["farben"].get(name).is_none() {
                        nein("farbe", &stelle, format!("Die Farbe {name} lässt sich nicht anpassen."));
                    } else if let Some(x) = x.as_str().filter(|x| self.farbe.as_ref().is_some_and(|m| m.is_match(x))) {
                        farben[name.as_str()] = x.into();
                    } else {
                        nein("farbe", &stelle, "Eine Farbe hat die Form #rrggbb mit Kleinbuchstaben.".into());
                    }
                }
            }
            _ => nein("farbe", "farben", "farben muss ein Objekt sein.".into()),
        }

        if !befunde.is_empty() {
            return Err(befunde);
        }
        let mut figur = json!({ "format": FORMAT, "fassung": FASSUNG, "id": id, "titel": titel, "basiert_auf": grund, "regler": regler });
        if let Some(h) = haare {
            figur["haare"] = h.into();
        }
        if let Some(k) = kleidung {
            figur["kleidung"] = k.into();
        }
        figur["farben"] = farben;
        figur["angaben"] = angaben;
        Ok(figur)
    }
}

/// Ob eine gepruefte Figur etwas an der Grundfigur aendert.
pub fn aendert(figur: &Value) -> bool {
    let voll = |feld: &str| figur[feld].as_object().is_some_and(|o| !o.is_empty());
    let form = |feld: &str| figur[feld].as_str().is_some_and(|s| s != "keine");
    voll("regler") || voll("farben") || form("haare") || form("kleidung")
}
