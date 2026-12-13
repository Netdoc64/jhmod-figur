//! Figur: eine gezeichnete Figur, die Antworten am PC mitspricht.
//!
//! Das Modul zeichnet und spricht nicht. Es nennt dem Host in seiner Ansicht eine Figur (Art `figur`, Ansicht 8),
//! zeigt den Stand und haelt die Schalter, die ein Mensch braucht: Figur an/aus, Stimme an/aus, Lautstaerke. Stimme,
//! Lippenbild und Zeichner gehoeren dem Host; der Quelltext des Zeichners liegt in diesem Repo unter `zeichner/`.
//!
//! Die Schalter sind die der Sprachausgabe des Hosts (`sprachausgabe_stand`, `sprachausgabe_einstellen`): die Figur
//! ist dort ein weiteres Feld, kein zweiter Speicher.
//!
//! Anpassen: Gesichtsform, Haare, Kleidung, Farben und Koerperbau sind Werte auf der Grundfigur (`format/FIGUR.md`).
//! Das Modul haelt sie in seinem Speicher, nennt sie dem Host im Feld `werte` der Figur und gibt sie als Text weiter.
//! Der Host prueft sie noch einmal, bevor er zeichnet.
//!
//! Gebaut mit dem JHMOD-SDK (Crate `jhmod-modul`, ab 5.2):
//!
//!   cargo test
//!   cargo build --release --target wasm32-unknown-unknown

use jhmod_modul::ansicht::{
    auswahl, feld, formular, gruppe, hinweis, knopf, schalter, text, Ansicht, Feldtyp, Knopf, Ton,
};
use jhmod_modul::figur::{self, Figurstand, Zustand};
use jhmod_modul::{jhmod_ki, jhmod_modul, json, speicher, werkbank, werkzeug, Antwort, Ereignis, Modul, Value};

mod anpassen;

// KI-Karte: wann und wie eine KI das Modul nutzt (jhmod.json, Feld ki, und ki.md). Sie gibt keine Rechte.
jhmod_ki!("../ki.md");

/// Stimmungen und Gesten, dieselbe Datei, die der Zeichner liest.
const STIMMUNGEN: &str = include_str!("../daten/stimmungen.json");

/// Fassung der Ansicht, ab der ein Host das Feld `werte` der Figur kennt (angepasste Figur).
const FASSUNG_WERTE: u32 = figur::FASSUNG_WERTE;

/// Schluessel im Speicher des Moduls: die gespeicherten Figuren und welche gerade gilt.
const ABLAGE: &str = "figuren";

/// Stufen der Lautstaerke in der Ansicht: Wert in Prozent und Wort.
const LAUT: [(&str, &str); 4] = [("30", "Leise"), ("60", "Mittel"), ("80", "Laut"), ("100", "Sehr laut")];

/// Was der Host mit `sprachausgabe_stand` meldet.
#[derive(Debug, Clone, PartialEq)]
struct Stand {
    /// Darf die Figur gezeichnet werden? Ein Host, der das Feld nicht kennt, zeichnet keine: dann nein.
    an: bool,
    /// Liest der Host Antworten vor?
    stimme: bool,
    /// `bereit` heisst: der Stimme fehlt nichts. Alles andere erklaert `text` samt naechstem Schritt.
    bereit: bool,
    text: String,
    lautstaerke: u8,
}

impl Stand {
    fn aus(v: &Value) -> Option<Stand> {
        let e = v.get("einstellung")?;
        Some(Stand {
            an: e.get("figur").and_then(Value::as_bool) == Some(true),
            stimme: e.get("an")?.as_bool()?,
            bereit: v.get("lage").and_then(Value::as_str) == Some("bereit"),
            text: v.get("text").and_then(Value::as_str).unwrap_or("").to_string(),
            lautstaerke: e.get("lautstaerke").and_then(Value::as_u64).map_or(80, |n| n.min(100) as u8),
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
    grenzen: anpassen::Grenzen,
    /// Die Figur, an der gerade gestellt wird: immer eine gepruefte angepasste Figur.
    entwurf: Value,
    /// Gespeicherte Figuren (geprueft), und die Kennung derjenigen, die gilt.
    gespeichert: Vec<Value>,
    aktiv: Option<String>,
    anpassen_offen: bool,
    weitergabe_offen: bool,
    /// Meldung im Bereich Anpassen.
    notiz: Option<(Ton, String)>,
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
        let grenzen = anpassen::Grenzen::default();
        Figur {
            entwurf: neuer_entwurf(&grenzen),
            grenzen,
            gespeichert: Vec::new(),
            aktiv: None,
            anpassen_offen: false,
            weitergabe_offen: false,
            notiz: None,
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

/// Die Grundfigur ohne Aenderung, als angepasste Figur geschrieben.
fn neuer_entwurf(g: &anpassen::Grenzen) -> Value {
    json!({
        "format": anpassen::FORMAT, "fassung": anpassen::FASSUNG, "id": "eigene", "titel": "Eigene Figur",
        "basiert_auf": g.grundfigur(), "regler": {}, "farben": {},
        "angaben": { "herkunft": "Im Modul angepasst.", "lizenz": "Nicht festgelegt", "alterseinstufung": "alle" },
    })
}

impl Figur {
    /// Liest die gespeicherten Figuren. Was die Pruefung nicht besteht, wird nicht uebernommen.
    fn ablage_lesen(&mut self) {
        let Ok(Some(roh)) = speicher::lesen(ABLAGE) else { return };
        let v: Value = roh.parse().unwrap_or(Value::Null);
        let max = self.grenzen.gespeichert_max();
        self.gespeichert = v["figuren"]
            .as_array()
            .map(|a| a.iter().filter_map(|f| self.grenzen.pruefe(f).ok()).take(max).collect())
            .unwrap_or_default();
        self.aktiv =
            v["aktiv"].as_str().filter(|id| self.gespeichert.iter().any(|f| f["id"] == **id)).map(str::to_string);
        if let Some(f) = self.aktiv.as_ref().and_then(|id| self.gespeichert.iter().find(|f| f["id"] == **id)) {
            self.entwurf = f.clone();
        }
    }

    fn ablage_schreiben(&mut self) -> bool {
        let v = json!({ "aktiv": self.aktiv, "figuren": self.gespeichert });
        match speicher::schreiben(ABLAGE, &v.to_string()) {
            Ok(()) => true,
            Err(speicher::Fehler::Voll | speicher::Fehler::ZuGross) => {
                self.notiz = Some((
                    Ton::Fehler,
                    "Der Speicher des Moduls ist voll. Lösch eine gespeicherte Figur und versuch es noch einmal."
                        .into(),
                ));
                false
            }
            Err(_) => {
                self.notiz =
                    Some((Ton::Fehler, "Die Figur ließ sich nicht speichern. Versuch es gleich noch einmal.".into()));
                false
            }
        }
    }

    /// Setzt ein Feld des Entwurfs und behaelt die Aenderung nur, wenn die Pruefung sie annimmt.
    fn stelle(&mut self, aendern: impl FnOnce(&mut Value)) {
        let mut neu = self.entwurf.clone();
        aendern(&mut neu);
        if let Ok(f) = self.grenzen.pruefe(&neu) {
            self.entwurf = f;
            self.notiz = None;
        }
    }

    /// Legt den Entwurf unter `titel` ab. Eine Figur mit derselben Kennung wird ersetzt.
    fn speichern(&mut self, titel: &str) {
        let mut f = self.entwurf.clone();
        f["titel"] = titel.trim().into();
        f["id"] = self.grenzen.kennung(titel).into();
        self.uebernehmen(f, "gespeichert");
    }

    /// Prueft `f`, legt sie ab und macht sie zur geltenden Figur.
    fn uebernehmen(&mut self, f: Value, wort: &str) {
        let f = match self.grenzen.pruefe(&f) {
            Ok(f) => f,
            Err(befunde) => {
                let saetze: Vec<String> = befunde.into_iter().take(3).map(|b| b.text).collect();
                self.notiz = Some((Ton::Warnung, format!("Nicht {wort}: {}", saetze.join(" "))));
                return;
            }
        };
        let id = f["id"].as_str().unwrap_or("").to_string();
        let vorher = (self.gespeichert.clone(), self.aktiv.clone());
        match self.gespeichert.iter().position(|g| g["id"] == f["id"]) {
            Some(i) => self.gespeichert[i] = f.clone(),
            None if self.gespeichert.len() >= self.grenzen.gespeichert_max() => {
                self.notiz = Some((
                    Ton::Warnung,
                    format!(
                        "Es sind schon {} Figuren gespeichert. Lösch eine, dann geht es weiter.",
                        self.gespeichert.len()
                    ),
                ));
                return;
            }
            None => self.gespeichert.push(f.clone()),
        }
        self.aktiv = Some(id);
        if self.ablage_schreiben() {
            self.notiz = Some((Ton::Ok, format!("„{}“ ist {wort} und gilt jetzt.", f["titel"].as_str().unwrap_or(""))));
            self.entwurf = f;
        } else {
            (self.gespeichert, self.aktiv) = vorher;
        }
    }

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
        if let Some(v) = self.rufe("sprachausgabe_stand", json!({})) {
            self.stand = Stand::aus(&v);
            if self.stand.is_none() {
                self.meldung =
                    Some((Ton::Fehler, "Der Host meldet einen Stand, den dieses Modul nicht lesen kann.".into()));
            }
        }
    }

    fn einstellen(&mut self, args: Value) {
        if let Some(v) = self.rufe("sprachausgabe_einstellen", args) {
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
            Ereignis::Start => {
                self.ablage_lesen();
                self.laden();
            }
            Ereignis::Takt => {
                self.geste = None;
                // Solange etwas fehlt oder laedt, nachsehen; sonst Ruhe.
                if self.stand.as_ref().is_none_or(|s| s.an && s.stimme && !s.bereit) {
                    self.laden();
                }
            }
            Ereignis::Eingabe { id, wert } if id == "an" => {
                if let Some(an) = wert.as_bool() {
                    self.gezeichnet = None;
                    self.einstellen(json!({ "figur": an }));
                }
            }
            Ereignis::Eingabe { id, wert } if id == "stimme" => {
                if let Some(an) = wert.as_bool() {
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
            Ereignis::Eingabe { id, wert } if id == "haare" || id == "kleidung" => {
                self.stelle(|f| f[id.as_str()] = wert);
            }
            Ereignis::Eingabe { id, wert } if id.starts_with("r:") => {
                let zahl = wert.as_str().and_then(|s| s.parse::<f64>().ok());
                self.stelle(|f| f["regler"][&id[2..]] = zahl.into());
            }
            Ereignis::Eingabe { id, wert } if id.starts_with("f:") => self.stelle(|f| {
                // Leer heisst: wie die Grundfigur.
                match (wert.as_str(), f["farben"].as_object_mut()) {
                    (Some(""), Some(farben)) => drop(farben.remove(&id[2..])),
                    _ => f["farben"][&id[2..]] = wert,
                }
            }),
            Ereignis::Eingabe { id, wert } if id == "wahl" => {
                let gewaehlt = wert.as_str().and_then(|id| self.gespeichert.iter().find(|f| f["id"] == *id)).cloned();
                self.aktiv = gewaehlt.as_ref().and_then(|f| f["id"].as_str()).map(str::to_string);
                self.entwurf = gewaehlt.unwrap_or_else(|| neuer_entwurf(&self.grenzen));
                self.notiz = None;
                self.ablage_schreiben();
            }
            Ereignis::Formular { id, werte, .. } if id == "sichern" => {
                self.speichern(werte.get("titel").and_then(Value::as_str).unwrap_or(""));
            }
            Ereignis::Formular { id, werte, .. } if id == "weitergabe" => {
                match self.grenzen.pruefe_text(werte.get("text").and_then(Value::as_str).unwrap_or("")) {
                    Ok(f) => self.uebernehmen(f, "übernommen"),
                    Err(befunde) => {
                        let saetze: Vec<String> = befunde.into_iter().take(3).map(|b| b.text).collect();
                        self.notiz = Some((Ton::Warnung, format!("Nicht übernommen: {}", saetze.join(" "))));
                    }
                }
            }
            Ereignis::Knopf { id } if id == "anpassen" => self.anpassen_offen = !self.anpassen_offen,
            Ereignis::Knopf { id } if id == "weitergabe" => self.weitergabe_offen = !self.weitergabe_offen,
            Ereignis::Knopf { id } if id == "zurueck" => {
                let mut f = neuer_entwurf(&self.grenzen);
                f["id"] = self.entwurf["id"].clone();
                f["titel"] = self.entwurf["titel"].clone();
                self.entwurf = f;
                self.notiz = None;
            }
            Ereignis::Knopf { id } if id == "loeschen" => {
                if let Some(aktiv) = self.aktiv.take() {
                    self.gespeichert.retain(|f| f["id"] != *aktiv);
                    self.entwurf = neuer_entwurf(&self.grenzen);
                    if self.ablage_schreiben() {
                        self.notiz = Some((Ton::Ok, "Gelöscht. Es gilt wieder die Grundfigur.".into()));
                    }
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
        a.leiste.push(schalter("stimme", "Stimme an", self.stand.as_ref().is_some_and(|s| s.stimme)));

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
                "Die Figur ist aus. Mit „Figur an“ erscheint sie hier und bewegt sich zu dem, was gerade geschieht. \
                 Solange sie aus ist, wird nichts gezeichnet.",
                Ton::Gedaempft,
            ));
            return a;
        }

        if self.schirm >= figur::FASSUNG {
            let mut f = figur::figur("fig", "Gezeichnete Figur, die mitspricht").stimmung(&self.stimmung);
            if let Some(g) = &self.geste {
                f = f.geste(g);
            }
            // Angepasste Figur: nur an einen Host, der das Feld kennt, und nur, was die eigene Pruefung besteht.
            // Ein aelterer Host wiese die ganze Ansicht ab; er zeigt weiter die Grundfigur.
            if self.schirm >= FASSUNG_WERTE && anpassen::aendert(&self.entwurf) {
                if let Ok(werte) = self.grenzen.pruefe(&self.entwurf) {
                    f = f.werte(werte);
                }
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

        if !stand.stimme {
            a.inhalt.push(text(
                "Die Stimme ist aus: Die Figur steht stumm da, Antworten erscheinen als Text. \
                 Mit „Stimme an“ liest das Programm Antworten vor.",
                Ton::Gedaempft,
            ));
        } else if !stand.bereit {
            a.inhalt.push(hinweis(stand.text.clone(), Ton::Warnung, Some(&knopf("neu", "Neu prüfen"))));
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
        self.anpassen_ansicht(&mut a);
        a
    }
}

impl Figur {
    /// Bereich „Anpassen“: Regler, Formen, Farben, Speichern, Weitergeben.
    fn anpassen_ansicht(&self, a: &mut Ansicht) {
        let g = &self.grenzen;
        let wahl = |id: String, name: &str, wert: &str, optionen: &[(String, String)]| {
            let o: Vec<(&str, &str)> = optionen.iter().map(|(w, t)| (w.as_str(), t.as_str())).collect();
            auswahl(id, name, wert, &o)
        };
        let mut kinder = Vec::new();
        if self.anpassen_offen {
            if let Some((ton, t)) = &self.notiz {
                kinder.push(hinweis(t.clone(), *ton, None));
            }
            if self.schirm < FASSUNG_WERTE {
                kinder.push(hinweis(
                    "Dieses Programm zeigt angepasste Figuren noch nicht: Du siehst weiter die Grundfigur. \
                     Was du hier einstellst und speicherst, bleibt erhalten und gilt nach dem nächsten Update des Programms.",
                    Ton::Info,
                    None,
                ));
            }
            let mut figuren = vec![(String::new(), "Grundfigur".to_string())];
            figuren.extend(
                self.gespeichert.iter().map(|f| {
                    (f["id"].as_str().unwrap_or("").to_string(), f["titel"].as_str().unwrap_or("").to_string())
                }),
            );
            kinder.push(wahl("wahl".into(), "Figur", self.aktiv.as_deref().unwrap_or(""), &figuren));

            for (gruppe_name, titel) in g.gruppen() {
                kinder.push(text(titel, Ton::Normal));
                for (name, titel) in g.regler(&gruppe_name) {
                    let wert = g.naechste_stufe(self.entwurf["regler"][&name].as_f64().unwrap_or(0.0));
                    kinder.push(wahl(format!("r:{name}"), &titel, &wert, &g.stufen(&name)));
                }
            }
            kinder.push(text("Haare und Kleidung", Ton::Normal));
            for (tafel, titel) in [("haare", "Haare"), ("kleidung", "Kleidung")] {
                kinder.push(wahl(
                    tafel.into(),
                    titel,
                    self.entwurf[tafel].as_str().unwrap_or("keine"),
                    &g.formen(tafel),
                ));
            }
            kinder.push(text("Farben", Ton::Normal));
            for (name, titel, mut farben) in g.farben() {
                let wert = self.entwurf["farben"][&name].as_str().unwrap_or("").to_string();
                // Eine Farbe aus einer uebernommenen Figur, die nicht in der Auswahl steht, bleibt waehlbar.
                if !wert.is_empty() && !farben.iter().any(|(w, _)| *w == wert) {
                    farben.push((wert.clone(), format!("Eigene ({wert})")));
                }
                farben.insert(0, (String::new(), "Wie die Grundfigur".into()));
                kinder.push(wahl(format!("f:{name}"), &titel, &wert, &farben));
            }

            let titel = feld("titel", "Name der Figur", Feldtyp::Text, self.entwurf["titel"].clone());
            kinder.push(formular("sichern", &[titel], &[knopf("speichern", "Als Zusatz speichern").haupt()]));

            let mut weiter = Vec::new();
            if self.weitergabe_offen {
                weiter.push(text(
                    "Eine Figur ist ein kurzer Text. Kopier ihn, um die Figur auf einen anderen Rechner zu bringen, \
                     oder füg hier den Text einer Figur ein und übernimm sie. Der Text wird geprüft und nie ausgeführt.",
                    Ton::Gedaempft,
                ));
                let inhalt = feld("text", "Figur als Text", Feldtyp::Bereich, self.entwurf.to_string().into());
                weiter.push(formular(
                    "weitergabe",
                    &[inhalt],
                    &[knopf("uebernehmen", "Figur aus dem Text übernehmen")],
                ));
            }
            kinder.push(gruppe("weitergabe", "Weitergeben und übernehmen", !self.weitergabe_offen, None, &[], weiter));
        }
        let knoepfe: Vec<Knopf> = if self.anpassen_offen {
            let mut k =
                vec![knopf("zurueck", "Auf die Grundfigur zurücksetzen").aus(!anpassen::aendert(&self.entwurf))];
            if let Some(f) = self.aktiv.as_ref().and_then(|id| self.gespeichert.iter().find(|f| f["id"] == **id)) {
                let titel = f["titel"].as_str().unwrap_or("");
                k.push(
                    knopf("loeschen", "Gespeicherte Figur löschen")
                        .gefahr(format!("„{titel}“ wirklich löschen? Das lässt sich nicht rückgängig machen.")),
                );
            }
            k
        } else {
            Vec::new()
        };
        a.inhalt.push(gruppe("anpassen", "Anpassen", !self.anpassen_offen, None, &knoepfe, kinder));
    }
}

jhmod_modul!(Figur, Figur::default(), abi = 5);

#[cfg(test)]
mod tests;
