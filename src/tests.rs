use super::*;
use jhmod_modul::ersatz;
use std::cell::RefCell;
use std::rc::Rc;

type Rufe = Rc<RefCell<Vec<(String, Value)>>>;

/// Host-Ersatz: merkt sich die Rufe und antwortet mit einem Stand, den `figur_einstellen` aendert.
fn host(an: bool, lage: &'static str) -> Rufe {
    let rufe: Rufe = Rc::new(RefCell::new(Vec::new()));
    let merk = rufe.clone();
    let mut stand = json!({ "an": an, "lage": lage, "text": if lage == "bereit" { "" } else { "Die Stimme fehlt noch." },
                             "naechster": if lage == "bereit" { "" } else { "Im Abschnitt Sprachausgabe nachladen." }, "lautstaerke": 80 });
    ersatz::setzen(move |name, args| {
        merk.borrow_mut().push((name.to_string(), args.clone()));
        if name == "figur_einstellen" {
            for (k, v) in args.as_object().unwrap() {
                stand[k] = v.clone();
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
    m.ereignis(Ereignis::Knopf { id: "still".into() });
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
    assert_eq!(namen(&r), vec!["figur_stand"], "aus heisst Ruhe: kein Ruf im Takt");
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
    assert_eq!(r.borrow().last().unwrap(), &("figur_einstellen".to_string(), json!({ "an": true })));
    let a = m.ansicht().wert();
    assert_eq!(a["leiste"][0]["wert"], json!(true));
    assert_eq!(a["leiste"][1]["aus"], json!(false), "Still ist bedienbar, wenn die Figur an ist");
    m.ereignis(Ereignis::Eingabe { id: "laut".into(), wert: json!("30") });
    assert_eq!(r.borrow().last().unwrap().1, json!({ "lautstaerke": 30 }));
    assert!(m.ansicht().json().contains("\"wert\":\"30\""));
    // Unsinn als Wert loest keinen Ruf aus.
    let vorher = r.borrow().len();
    m.ereignis(Ereignis::Eingabe { id: "laut".into(), wert: json!("laut") });
    m.ereignis(Ereignis::Eingabe { id: "laut".into(), wert: json!("400") });
    m.ereignis(Ereignis::Eingabe { id: "an".into(), wert: json!("ja") });
    assert_eq!(r.borrow().len(), vorher);
}

#[test]
fn fehlt_etwas_steht_ursache_und_naechster_schritt_da_und_der_takt_sieht_nach() {
    let r = host(true, "fehlt");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    let t = m.ansicht().json();
    assert!(t.contains("Die Stimme fehlt noch. Nächster Schritt: Im Abschnitt Sprachausgabe nachladen."), "{t}");
    m.ereignis(Ereignis::Takt);
    assert_eq!(namen(&r), vec!["figur_stand", "figur_stand"]);
}

#[test]
fn still_ruft_den_host_und_bestaetigt() {
    let r = host(true, "bereit");
    let mut m = Figur::default();
    m.ereignis(Ereignis::Start);
    m.ereignis(Ereignis::Knopf { id: "still".into() });
    assert_eq!(r.borrow().last().unwrap(), &("figur_still".to_string(), json!({})));
    assert!(m.ansicht().json().contains("Still. Stimme und Figur haben angehalten."));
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
    host(true, "fehlt");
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
}
