use super::*;
use jhmod_modul::ersatz;
use std::cell::RefCell;
use std::rc::Rc;

type Rufe = Rc<RefCell<Vec<(String, Value)>>>;

const FEHLT: &str = "Es fehlen noch Dateien. Nächster Schritt: Fehlendes laden.";

/// Host-Ersatz: merkt sich die Rufe und antwortet mit einem Stand, den `sprachausgabe_einstellen` aendert.
/// `figur` ist der Schalter der Figur, `lage` die Lage der Stimme (`aus` heisst: Stimme aus).
fn host(figur: bool, lage: &'static str) -> Rufe {
    let rufe: Rufe = Rc::new(RefCell::new(Vec::new()));
    let merk = rufe.clone();
    let mut stand = json!({
        "einstellung": { "an": lage != "aus", "stimme": "F1", "lautstaerke": 80, "figur": figur },
        "lage": lage,
        "text": if lage == "bereit" { "" } else { FEHLT },
    });
    ersatz::setzen(move |name, args| {
        merk.borrow_mut().push((name.to_string(), args.clone()));
        if name == "sprachausgabe_einstellen" {
            for (k, v) in args.as_object().unwrap() {
                stand["einstellung"][k] = v.clone();
            }
        }
        json!({ "ok": true, "ergebnis": stand })
    });
    rufe
}

fn schirm(m: &mut Figur, fassung: u32) {
    m.ereignis(Ereignis::aus_json(json!({ "art": "schirm", "ansicht": fassung })));
}

fn namen(r: &Rufe) -> Vec<String> {
    r.borrow().iter().map(|(n, _)| n.clone()).collect()
}

#[test]
fn ki_karte_gueltig() {
    let befunde = jhmod_modul::ki::pruefen_json(include_str!("../jhmod.json"), Some(include_bytes!("../ki.md")));
    assert!(befunde.is_empty(), "{befunde:?}");
}

#[test]
fn manifest_nennt_genau_die_gerufenen_werkzeuge() {
    let manifest: Value = include_str!("../jhmod.json").parse().unwrap();
    let r = host(true, "bereit");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    m.ereignis(Ereignis::Eingabe { id: "an".into(), wert: json!(false) });
    let mut gerufen = namen(&r);
    gerufen.sort();
    gerufen.dedup();
    let mut erklaert: Vec<String> =
        manifest["werkzeuge"].as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect();
    erklaert.sort();
    assert_eq!(gerufen, erklaert);
    assert_eq!(manifest["abi"], json!(5));
    assert_eq!(manifest["origins"], json!([]), "kein Netz");
}

#[test]
fn aus_ab_werk_zeigt_keine_figur_und_ruft_nicht_im_takt() {
    let r = host(false, "aus");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    schirm(&mut m, 8);
    let a = m.ansicht().wert();
    assert_eq!(a["ansicht"], json!(1), "ohne Figur bleibt die Ansicht bei Fassung 1");
    assert!(a.to_string().contains("Die Figur ist aus."));
    assert!(!a.to_string().contains("\"art\":\"figur\""));
    for _ in 0..5 {
        m.ereignis(Ereignis::Takt);
    }
    assert_eq!(namen(&r), vec!["sprachausgabe_stand"], "aus heisst Ruhe: kein Ruf im Takt");
}

#[test]
fn figur_erst_wenn_der_host_fassung_acht_nennt() {
    host(true, "bereit");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    let ohne = m.ansicht().wert();
    assert!(ohne["ansicht"].as_u64().unwrap() <= 3, "ohne schirm hoechstens Fassung 3");
    assert!(ohne.to_string().contains("noch nicht zeichnen"));
    schirm(&mut m, 7);
    assert!(m.ansicht().wert()["ansicht"].as_u64().unwrap() <= 3);
    schirm(&mut m, 8);
    let mit = m.ansicht().wert();
    assert_eq!(mit["ansicht"], json!(8));
    let f = mit["inhalt"].as_array().unwrap().iter().find(|e| e["art"] == "figur").expect("figur in der Ansicht");
    assert_eq!(f["stimmung"], json!("neutral"));
    assert!(f.get("figur").is_none(), "die mitgelieferte Figur des Hosts");
    assert_eq!(mit["inhalt"].as_array().unwrap().iter().filter(|e| e["art"] == "figur").count(), 1);
}

#[test]
fn schalter_stellt_ein_und_zeigt_den_neuen_stand() {
    let r = host(false, "aus");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    schirm(&mut m, 8);
    m.ereignis(Ereignis::Eingabe { id: "an".into(), wert: json!(true) });
    assert_eq!(r.borrow().last().unwrap(), &("sprachausgabe_einstellen".to_string(), json!({ "figur": true })));
    let a = m.ansicht().wert();
    assert_eq!(a["leiste"][0]["wert"], json!(true));
    assert_eq!(a["leiste"][1]["wert"], json!(false), "die Stimme bleibt, wie sie war");
    assert!(a.to_string().contains("Die Figur steht stumm da"), "ohne Stimme steht da, was das heisst");
    m.ereignis(Ereignis::Eingabe { id: "stimme".into(), wert: json!(true) });
    assert_eq!(r.borrow().last().unwrap().1, json!({ "an": true }));
    assert_eq!(m.ansicht().wert()["leiste"][1]["wert"], json!(true));
    m.ereignis(Ereignis::Eingabe { id: "laut".into(), wert: json!("30") });
    assert_eq!(r.borrow().last().unwrap().1, json!({ "lautstaerke": 30 }));
    assert!(m.ansicht().json().contains("\"wert\":\"30\""));
    // Unsinn als Wert loest keinen Ruf aus.
    let vorher = r.borrow().len();
    m.ereignis(Ereignis::Eingabe { id: "laut".into(), wert: json!("laut") });
    m.ereignis(Ereignis::Eingabe { id: "laut".into(), wert: json!("400") });
    m.ereignis(Ereignis::Eingabe { id: "an".into(), wert: json!("ja") });
    m.ereignis(Ereignis::Eingabe { id: "stimme".into(), wert: json!(1) });
    assert_eq!(r.borrow().len(), vorher);
}

#[test]
fn fehlt_etwas_steht_ursache_und_naechster_schritt_da_und_der_takt_sieht_nach() {
    let r = host(true, "bedarfFehlt");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    let t = m.ansicht().json();
    assert!(t.contains(FEHLT), "{t}");
    m.ereignis(Ereignis::Takt);
    assert_eq!(namen(&r), vec!["sprachausgabe_stand", "sprachausgabe_stand"]);
}

#[test]
fn ein_host_ohne_figur_im_stand_zeigt_keine() {
    // Ein Host, der die Figur nicht kennt, meldet das Feld nicht: dann ist sie aus.
    ersatz::setzen(
        |_, _| json!({ "ok": true, "ergebnis": { "einstellung": { "an": true, "stimme": "F1", "lautstaerke": 80 }, "lage": "bereit", "text": "" } }),
    );
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    schirm(&mut m, 8);
    let a = m.ansicht().json();
    assert!(a.contains("Die Figur ist aus."));
    assert!(!a.contains("\"art\":\"figur\""));
}

#[test]
fn abweisung_und_fehler_nennen_grund_und_ausweg() {
    ersatz::setzen(
        |_, _| json!({ "ok": false, "code": "gesperrt", "message": "Nicht freigegeben", "next": "Am Host freigeben" }),
    );
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    let t = m.ansicht().json();
    assert!(t.contains("Nicht freigegeben – Am Host freigeben"), "{t}");
    assert!(t.contains("Neu laden"));
    ersatz::entfernen();
    m.ereignis(Ereignis::Knopf { id: "neu".into() });
    assert!(m.ansicht().json().contains("Der Host antwortet nicht"));
    // Ein Stand ohne Pflichtfeld ist kein Stand.
    ersatz::setzen(|_, _| json!({ "ok": true, "ergebnis": { "lage": "bereit" } }));
    m.ereignis(Ereignis::Knopf { id: "neu".into() });
    assert!(m.ansicht().json().contains("nicht lesen kann"));
}

#[test]
fn stimmung_und_geste_nur_aus_der_liste() {
    host(true, "bereit");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    schirm(&mut m, 8);
    m.ereignis(Ereignis::Knopf { id: "probe".into() });
    let offen = m.ansicht().wert();
    let probe = offen["inhalt"].as_array().unwrap().iter().find(|e| e["id"] == "probe").unwrap();
    assert_eq!(probe["zu"], json!(false));
    let daten: Value = STIMMUNGEN.parse().unwrap();
    let wahl = probe["kinder"].as_array().unwrap().iter().find(|e| e["id"] == "stimmung").unwrap();
    assert_eq!(wahl["optionen"].as_array().unwrap().len(), daten["stimmungen"].as_object().unwrap().len());
    assert_eq!(probe["knoepfe"].as_array().unwrap().len(), daten["gesten"].as_object().unwrap().len());

    let figur_el = |m: &Figur| {
        m.ansicht().wert()["inhalt"].as_array().unwrap().iter().find(|e| e["art"] == "figur").unwrap().clone()
    };
    m.ereignis(Ereignis::Eingabe { id: "stimmung".into(), wert: json!("freudig") });
    m.ereignis(Ereignis::Knopf { id: "geste:nicken".into() });
    assert_eq!(figur_el(&m)["stimmung"], json!("freudig"));
    assert_eq!(figur_el(&m)["geste"], json!("nicken"));
    m.ereignis(Ereignis::Takt);
    assert!(figur_el(&m).get("geste").is_none(), "die Geste gilt einmal");
    m.ereignis(Ereignis::Eingabe { id: "stimmung".into(), wert: json!("wuetend_und_fremd") });
    m.ereignis(Ereignis::Knopf { id: "geste:salto".into() });
    assert_eq!(figur_el(&m)["stimmung"], json!("neutral"), "Unbekanntes wird neutral");
    assert!(figur_el(&m).get("geste").is_none());
}

#[test]
fn meldung_des_hosts_ueber_die_gezeichnete_figur() {
    host(true, "bereit");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    schirm(&mut m, 8);
    m.ereignis(Ereignis::aus_json(
        json!({ "art": "figurstand", "id": "fig", "zustand": "ersatz", "grund": "kein WebGPU" }),
    ));
    assert!(m.ansicht().json().contains("Vereinfachtes Bild (kein WebGPU). Stimme und Antworten laufen normal."));
    m.ereignis(Ereignis::aus_json(
        json!({ "art": "figurstand", "id": "fig", "zustand": "fehler", "grund": "x".repeat(900) }),
    ));
    let t = m.ansicht().json();
    assert!(t.contains("laufen ohne sie weiter"));
    assert!(!t.contains(&"x".repeat(201)), "der Grund des Hosts wird gekuerzt");
    m.ereignis(Ereignis::aus_json(json!({ "art": "figurstand", "id": "fig", "zustand": "bereit" })));
    assert!(!m.ansicht().json().contains("Vereinfachtes Bild"));
}

#[test]
fn jede_ansicht_bleibt_im_wortschatz_des_vertrags() {
    let vertrag: Value = jhmod_modul::VERTRAG.parse().unwrap();
    host(true, "bedarfFehlt");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    schirm(&mut m, 8);
    m.ereignis(Ereignis::Knopf { id: "probe".into() });
    m.ereignis(Ereignis::Knopf { id: "geste:neigen".into() });
    fn pruefe(e: &Value, vertrag: &Value) {
        let art = e["art"].as_str().unwrap();
        let erlaubt = vertrag["elemente"][art].as_array().unwrap_or_else(|| panic!("unbekannte Art {art}"));
        for k in e.as_object().unwrap().keys() {
            assert!(erlaubt.iter().any(|f| f == k), "{art}.{k} nicht im Vertrag");
        }
        for kind in e.get("kinder").and_then(Value::as_array).into_iter().flatten() {
            pruefe(kind, vertrag);
        }
    }
    let a = m.ansicht().wert();
    for e in a["leiste"].as_array().unwrap().iter().chain(a["inhalt"].as_array().unwrap()) {
        pruefe(e, &vertrag);
    }
    assert!(m.ansicht().json().len() < 8000, "die Ansicht bleibt klein");
    // Auch mit offenem Bereich Anpassen und offener Weitergabe.
    m.ereignis(Ereignis::Knopf { id: "anpassen".into() });
    m.ereignis(Ereignis::Knopf { id: "weitergabe".into() });
    m.ereignis(formular_ab("sichern", "speichern", json!({ "titel": "Probe" })));
    let a = m.ansicht().wert();
    for e in a["leiste"].as_array().unwrap().iter().chain(a["inhalt"].as_array().unwrap()) {
        pruefe(e, &vertrag);
    }
    let groesse = m.ansicht().json().len();
    assert!(groesse < 24_000, "auch offen bleibt die Ansicht weit unter der Grenze des Vertrags: {groesse}");
    let text_max = vertrag["grenzen"]["ansicht"]["textMax"].as_u64().unwrap() as usize;
    assert!(m.entwurf.to_string().len() < text_max, "eine Figur passt als Text in ein Feld");
}

// ── Anpassen ─────────────────────────────────────────────────────────────────────────────────────────────────────

/// Modul mit eingeschalteter Figur und offenem Bereich Anpassen.
fn angepasst() -> Figur {
    speicher::ersatz_leeren();
    host(true, "bereit");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    schirm(&mut m, 8);
    m.ereignis(Ereignis::Knopf { id: "anpassen".into() });
    m
}

fn formular_ab(id: &str, knopf: &str, werte: Value) -> Ereignis {
    Ereignis::aus_json(json!({ "art": "formular", "id": id, "knopf": knopf, "werte": werte }))
}

fn eingabe(m: &mut Figur, id: &str, wert: Value) {
    m.ereignis(Ereignis::Eingabe { id: id.into(), wert });
}

/// Sucht ein Element mit dieser `id` in der ganzen Ansicht.
fn element(v: &Value, id: &str) -> Option<Value> {
    match v {
        Value::Object(o) if o.get("id").and_then(Value::as_str) == Some(id) && o.contains_key("art") => Some(v.clone()),
        Value::Object(o) => o.values().find_map(|x| element(x, id)),
        Value::Array(a) => a.iter().find_map(|x| element(x, id)),
        _ => None,
    }
}

#[test]
fn pruefung_urteilt_wie_der_pruefer_ueber_die_gemeinsamen_beispiele() {
    let g = anpassen::Grenzen::default();
    let beispiele: Value = include_str!("../format/figur-beispiele.json").parse().unwrap();
    for f in beispiele["gueltig"].as_array().unwrap() {
        let geprueft = g.pruefe(f).unwrap_or_else(|b| panic!("{}: {b:?}", f["id"]));
        assert_eq!(geprueft["id"], f["id"]);
        assert_eq!(
            g.pruefe_text(&geprueft.to_string()).unwrap(),
            geprueft,
            "was die Pruefung liefert, nimmt sie wieder an"
        );
    }
    let ungueltig = beispiele["ungueltig"].as_array().unwrap();
    assert!(ungueltig.len() >= 12);
    for fall in ungueltig {
        let code = fall["code"].as_str().unwrap();
        let befunde = g.pruefe(&fall["figur"]).expect_err(code);
        assert!(befunde.iter().any(|b| b.code == code), "{code}: gemeldet wurde {befunde:?}");
        assert!(befunde.iter().all(|b| b.text.chars().count() > 10));
    }
    assert_eq!(g.pruefe_text("{\"format\":").unwrap_err()[0].code, "kaputt");
    assert_eq!(g.pruefe_text("[]").unwrap_err()[0].code, "kaputt");
    assert_eq!(g.pruefe_text(&" ".repeat(100_000)).unwrap_err()[0].code, "groesse");
}

#[test]
fn regler_formen_und_farben_stehen_in_der_ansicht_und_stellen_den_entwurf() {
    let mut m = angepasst();
    let a = m.ansicht().wert();
    let g: Value = include_str!("../daten/figur-grenzen.json").parse().unwrap();
    for name in g["werte"]["regler"].as_object().unwrap().keys() {
        let e = element(&a, &format!("r:{name}")).unwrap_or_else(|| panic!("Regler {name} fehlt"));
        assert_eq!(e["wert"], json!("0"), "{name} steht auf der Grundfigur");
        assert_eq!(e["optionen"].as_array().unwrap().len(), g["werte"]["stufen"].as_array().unwrap().len());
        assert!(!e.to_string().contains('{') || !e.to_string().contains("{niedrig}"));
    }
    for name in g["werte"]["farben"].as_object().unwrap().keys() {
        assert_eq!(element(&a, &format!("f:{name}")).unwrap()["wert"], json!(""), "{name}: wie die Grundfigur");
    }
    assert_eq!(element(&a, "haare").unwrap()["wert"], json!("keine"));
    assert_eq!(element(&a, "zurueck").unwrap()["aus"], json!(true), "nichts geaendert: nichts zurueckzusetzen");

    eingabe(&mut m, "r:gesicht_breite", json!("0.5"));
    eingabe(&mut m, "haare", json!("kurz"));
    eingabe(&mut m, "kleidung", json!("shirt"));
    eingabe(&mut m, "f:haare", json!("#a8482c"));
    assert_eq!(m.entwurf["regler"], json!({ "gesicht_breite": 0.5 }));
    assert_eq!(m.entwurf["haare"], json!("kurz"));
    assert_eq!(m.entwurf["farben"], json!({ "haare": "#a8482c" }));
    let a = m.ansicht().wert();
    assert_eq!(element(&a, "r:gesicht_breite").unwrap()["wert"], json!("0.5"));
    assert_eq!(element(&a, "f:haare").unwrap()["wert"], json!("#a8482c"));
    assert_eq!(element(&a, "zurueck").unwrap()["aus"], json!(false));

    // Unsinn aendert nichts: unbekannter Regler, Wert ausserhalb, unbekannte Form, keine Farbe, Adresse.
    let vorher = m.entwurf.clone();
    eingabe(&mut m, "r:fluegel", json!("1"));
    eingabe(&mut m, "r:gesicht_breite", json!("7"));
    eingabe(&mut m, "r:gesicht_breite", json!("breit"));
    eingabe(&mut m, "haare", json!("flammen"));
    eingabe(&mut m, "f:haare", json!("rot"));
    eingabe(&mut m, "f:zahn", json!("#000000"));
    eingabe(&mut m, "f:haut", json!(["#000000"]));
    assert_eq!(m.entwurf, vorher);

    eingabe(&mut m, "f:haare", json!(""));
    assert_eq!(m.entwurf["farben"], json!({}), "leer heisst: wie die Grundfigur");
    eingabe(&mut m, "r:gesicht_breite", json!("0"));
    assert_eq!(m.entwurf["regler"], json!({}));
    m.ereignis(Ereignis::Knopf { id: "zurueck".into() });
    assert!(!anpassen::aendert(&m.entwurf));
}

#[test]
fn als_zusatz_speichern_legt_im_speicher_ab_und_gilt_nach_dem_neustart() {
    let mut m = angepasst();
    eingabe(&mut m, "r:schultern", json!("1"));
    eingabe(&mut m, "f:ring", json!("#f2c14e"));
    m.ereignis(formular_ab("sichern", "speichern", json!({ "titel": "Große Schultern" })));
    assert!(m.ansicht().json().contains("ist gespeichert und gilt jetzt"));
    let ablage: Value = speicher::lesen(ABLAGE).unwrap().expect("im Speicher des Moduls").parse().unwrap();
    assert_eq!(ablage["aktiv"], json!("grosse_schultern"));
    assert_eq!(ablage["figuren"][0]["regler"], json!({ "schultern": 1.0 }));
    assert_eq!(ablage["figuren"][0]["titel"], json!("Große Schultern"));

    // Neustart: dieselbe Figur gilt wieder.
    let mut neu = Figur::default();
    neu.ereignis(Ereignis::Start);
    schirm(&mut neu, 8);
    neu.ereignis(Ereignis::Knopf { id: "anpassen".into() });
    assert_eq!(neu.aktiv.as_deref(), Some("grosse_schultern"));
    assert_eq!(neu.entwurf["farben"], json!({ "ring": "#f2c14e" }));
    let a = neu.ansicht().wert();
    assert_eq!(element(&a, "wahl").unwrap()["wert"], json!("grosse_schultern"));
    assert_eq!(element(&a, "r:schultern").unwrap()["wert"], json!("1"));
    assert!(element(&a, "loeschen").unwrap()["nachfrage"].as_str().unwrap().contains("Große Schultern"));

    // Derselbe Name ersetzt, ein anderer kommt dazu; die Grundfigur laesst sich wieder waehlen.
    eingabe(&mut neu, "haare", json!("lang"));
    neu.ereignis(formular_ab("sichern", "speichern", json!({ "titel": "Große Schultern" })));
    assert_eq!(neu.gespeichert.len(), 1);
    neu.ereignis(formular_ab("sichern", "speichern", json!({ "titel": "Zweite" })));
    assert_eq!(neu.gespeichert.len(), 2);
    eingabe(&mut neu, "wahl", json!(""));
    assert_eq!(neu.aktiv, None);
    assert!(!anpassen::aendert(&neu.entwurf));
    eingabe(&mut neu, "wahl", json!("zweite"));
    assert_eq!(neu.entwurf["haare"], json!("lang"));
    neu.ereignis(Ereignis::Knopf { id: "loeschen".into() });
    assert_eq!(neu.gespeichert.len(), 1);
    let ablage: Value = speicher::lesen(ABLAGE).unwrap().unwrap().parse().unwrap();
    assert_eq!(ablage["aktiv"], Value::Null);
    assert_eq!(ablage["figuren"].as_array().unwrap().len(), 1);

    // Ein Name ohne Inhalt oder mit Adresse wird nicht gespeichert und sagt warum.
    for titel in ["", "   ", "www.beispiel.example"] {
        neu.ereignis(formular_ab("sichern", "speichern", json!({ "titel": titel })));
        assert!(neu.ansicht().json().contains("Nicht gespeichert"), "{titel:?}");
        assert_eq!(neu.gespeichert.len(), 1);
    }
}

#[test]
fn eine_gespeicherte_figur_nimmt_ein_zweiter_rechner_als_text_an() {
    let mut erster = angepasst();
    eingabe(&mut erster, "r:augen_groesse", json!("-0.5"));
    eingabe(&mut erster, "kleidung", json!("hoch"));
    erster.ereignis(formular_ab("sichern", "speichern", json!({ "titel": "Kleine Augen" })));
    erster.ereignis(Ereignis::Knopf { id: "weitergabe".into() });
    let feld = element(&erster.ansicht().wert(), "weitergabe").unwrap();
    let form = feld["kinder"].as_array().unwrap().iter().find(|e| e["art"] == "formular").unwrap().clone();
    let text = form["felder"][0]["wert"].as_str().unwrap().to_string();
    assert_eq!(form["felder"][0]["typ"], json!("bereich"));

    // Zweiter Rechner: leerer Speicher, der Text wird eingefuegt.
    let mut zweiter = angepasst();
    assert!(zweiter.gespeichert.is_empty());
    zweiter.ereignis(formular_ab("weitergabe", "uebernehmen", json!({ "text": text })));
    assert!(zweiter.ansicht().json().contains("ist übernommen und gilt jetzt"));
    assert_eq!(zweiter.aktiv.as_deref(), Some("kleine_augen"));
    assert_eq!(zweiter.entwurf, erster.entwurf);
    assert!(speicher::lesen(ABLAGE).unwrap().unwrap().contains("kleine_augen"));

    // Was keine Figur ist, wird mit Grund abgewiesen und aendert nichts.
    let vorher = zweiter.entwurf.clone();
    for (text, wort) in [
        ("kein json", "kein lesbares JSON"),
        ("{\"format\":\"jhmod-figur-werte\",\"fassung\":7}", "Erwartet wird das Format"),
        (
            &text.replace("\"kleidung\":\"hoch\"", "\"kleidung\":\"hoch\",\"modell\":\"figur.vrm\""),
            "gibt es in diesem Format nicht",
        ),
        (&text.replace("Kleine Augen", "<script>x</script>"), "keinen Programmtext"),
    ] {
        zweiter.ereignis(formular_ab("weitergabe", "uebernehmen", json!({ "text": text })));
        let a = zweiter.ansicht().json();
        assert!(a.contains("Nicht übernommen") && a.contains(wort), "{wort}");
        assert_eq!(zweiter.entwurf, vorher);
        assert_eq!(zweiter.gespeichert.len(), 1);
    }
}

#[test]
fn ein_verdorbener_speicher_wird_nicht_uebernommen_und_die_zahl_der_figuren_ist_begrenzt() {
    speicher::ersatz_leeren();
    host(true, "bereit");
    speicher::schreiben(ABLAGE, "{\"aktiv\":\"x\",\"figuren\":[{\"format\":\"anders\"},7,null]}").unwrap();
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    assert!(m.gespeichert.is_empty());
    assert_eq!(m.aktiv, None);
    speicher::schreiben(ABLAGE, "kein json").unwrap();
    m.ereignis(Ereignis::Start);
    assert!(m.gespeichert.is_empty());

    let max = m.grenzen.gespeichert_max();
    assert!(max >= 4);
    for i in 0..max + 2 {
        m.ereignis(formular_ab("sichern", "speichern", json!({ "titel": format!("Figur {i}") })));
    }
    assert_eq!(m.gespeichert.len(), max);
    m.ereignis(Ereignis::Knopf { id: "anpassen".into() });
    assert!(m.ansicht().json().contains("Lösch eine, dann geht es weiter"));
}

#[test]
fn kennung_aus_dem_namen() {
    let g = anpassen::Grenzen::default();
    assert_eq!(g.kennung("Große Schultern"), "grosse_schultern");
    assert_eq!(g.kennung("  Ärger & Co. 2 "), "arger_co_2");
    assert_eq!(g.kennung("123"), "figur_123");
    assert!(g.kennung(&"x".repeat(80)).len() <= 32);
    assert_eq!(g.kennung("über"), "uber");
}

#[test]
fn angepasste_figur_geht_nur_an_einen_host_ab_fassung_neun() {
    let mut m = angepasst();
    eingabe(&mut m, "r:gesicht_breite", json!("0.5"));
    // Fassung 8: der Host kennt das Feld nicht, die Ansicht bleibt ohne es und bei Fassung 8.
    let a = m.ansicht().wert();
    let f = element(&a, "fig").expect("Figur");
    assert!(f.get("werte").is_none());
    assert_eq!(a["ansicht"], json!(8));
    // Fassung 9: die Werte stehen da, in fester Form und unter der Grenze des SDK.
    schirm(&mut m, 9);
    let a = m.ansicht().wert();
    let f = element(&a, "fig").expect("Figur");
    assert_eq!(a["ansicht"], json!(9));
    assert_eq!(f["werte"]["format"], json!(anpassen::FORMAT));
    assert_eq!(f["werte"]["regler"]["gesicht_breite"], json!(0.5));
    assert!(f.get("figur").is_none(), "nie neben einer Figurdatei");
    assert!(f["werte"].to_string().len() <= figur::WERTE_MAX_BYTES);
    // Zurueck auf die Grundfigur: ohne Abweichung kein Feld, die Ansicht faellt auf Fassung 8.
    m.ereignis(Ereignis::Knopf { id: "zurueck".into() });
    let a = m.ansicht().wert();
    assert!(element(&a, "fig").expect("Figur").get("werte").is_none());
    assert_eq!(a["ansicht"], json!(8));
}
