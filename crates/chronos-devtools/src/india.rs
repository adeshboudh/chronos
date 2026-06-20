//! Real sample vault: Indian politics after Independence (1947–2024).

use chronos_core::Edtf;
use chronos_core::model::{
    Claim, ClaimStatus, Concept, Document, Entity, EntityType, Event, EventDate, Link, Node,
    Relation,
};
use std::collections::BTreeMap;

fn edtf(s: &str) -> Edtf {
    Edtf::parse(s).unwrap_or_else(|e| panic!("bad EDTF {s:?}: {e}"))
}

fn point(s: &str) -> EventDate {
    EventDate::Point(edtf(s))
}

fn range(start: &str, end: &str) -> EventDate {
    EventDate::Range {
        start: edtf(start),
        end: Some(edtf(end)),
    }
}

fn link(to: &str, rel: Relation) -> Link {
    Link {
        to: to.to_string(),
        relation: rel,
        role: None,
        confidence: None,
        note: None,
        sources: vec![],
        extra: BTreeMap::new(),
    }
}

fn link_note(to: &str, rel: Relation, note: &str) -> Link {
    Link {
        to: to.to_string(),
        relation: rel,
        role: None,
        confidence: None,
        note: Some(note.to_string()),
        sources: vec![],
        extra: BTreeMap::new(),
    }
}

// ── Entities ─────────────────────────────────────────────────────────────────

fn entities() -> Vec<Node> {
    let p = |id: &str, name: &str, aliases: Vec<&str>, body: &str| {
        Node::Entity(Entity {
            id: id.to_string(),
            name: name.to_string(),
            aliases: aliases.into_iter().map(|s| s.to_string()).collect(),
            entity_type: EntityType::Person,
            birth_date: None,
            death_date: None,
            tags: vec!["india".to_string(), "politics".to_string()],
            links: vec![],
            body: body.to_string(),
            color: None,
            extra: BTreeMap::new(),
        })
    };
    let party = |id: &str, name: &str, aliases: Vec<&str>, body: &str| {
        Node::Entity(Entity {
            id: id.to_string(),
            name: name.to_string(),
            aliases: aliases.into_iter().map(|s| s.to_string()).collect(),
            entity_type: EntityType::Party,
            birth_date: None,
            death_date: None,
            tags: vec!["india".to_string(), "politics".to_string()],
            links: vec![],
            body: body.to_string(),
            color: None,
            extra: BTreeMap::new(),
        })
    };
    let org = |id: &str, name: &str, body: &str| {
        Node::Entity(Entity {
            id: id.to_string(),
            name: name.to_string(),
            aliases: vec![],
            entity_type: EntityType::Org,
            birth_date: None,
            death_date: None,
            tags: vec!["india".to_string()],
            links: vec![],
            body: body.to_string(),
            color: None,
            extra: BTreeMap::new(),
        })
    };
    let inst = |id: &str, name: &str, body: &str| {
        Node::Entity(Entity {
            id: id.to_string(),
            name: name.to_string(),
            aliases: vec![],
            entity_type: EntityType::Institution,
            birth_date: None,
            death_date: None,
            tags: vec!["india".to_string()],
            links: vec![],
            body: body.to_string(),
            color: None,
            extra: BTreeMap::new(),
        })
    };
    let place = |id: &str, name: &str, aliases: Vec<&str>, body: &str| {
        Node::Entity(Entity {
            id: id.to_string(),
            name: name.to_string(),
            aliases: aliases.into_iter().map(|s| s.to_string()).collect(),
            entity_type: EntityType::Place,
            birth_date: None,
            death_date: None,
            tags: vec!["india".to_string()],
            links: vec![],
            body: body.to_string(),
            color: None,
            extra: BTreeMap::new(),
        })
    };

    vec![
        // People
        p(
            "jawaharlal-nehru",
            "Jawaharlal Nehru",
            vec!["Pandit Nehru", "Chacha Nehru"],
            "First Prime Minister of India (1947–1964). Architect of non-alignment, secular democracy, and planned economy. Led India through partition and established foundational institutions.\n",
        ),
        p(
            "vallabhbhai-patel",
            "Vallabhbhai Patel",
            vec!["Sardar Patel", "Iron Man of India"],
            "Deputy Prime Minister and Home Minister (1947–1950). Integrated 562 princely states into the Indian Union. Died in office 1950.\n",
        ),
        p(
            "br-ambedkar",
            "B.R. Ambedkar",
            vec!["Babasaheb Ambedkar"],
            "Principal architect of the Constitution of India. Law Minister in Nehru cabinet. Leader of the Dalit rights movement. Converted to Buddhism in 1956.\n",
        ),
        p(
            "mahatma-gandhi",
            "Mohandas Karamchand Gandhi",
            vec!["Mahatma Gandhi", "Bapu"],
            "Father of the Nation. Led the Indian independence movement through non-violent civil disobedience. Assassinated on 1948-01-30 by Nathuram Godse.\n",
        ),
        p(
            "lal-bahadur-shastri",
            "Lal Bahadur Shastri",
            vec![],
            "Second Prime Minister of India (1964–1966). Led India during the 1965 war with Pakistan. Coined \"Jai Jawan Jai Kisan.\" Died in Tashkent hours after signing the peace agreement.\n",
        ),
        p(
            "indira-gandhi",
            "Indira Gandhi",
            vec![],
            "Third (and fifth) Prime Minister of India. Daughter of Nehru. Led India to victory in 1971 war; oversaw Pokhran I nuclear test; declared Emergency 1975–77. Assassinated 1984 by her Sikh bodyguards after Operation Blue Star.\n",
        ),
        p(
            "rajiv-gandhi",
            "Rajiv Gandhi",
            vec![],
            "Sixth Prime Minister (1984–1989). Son of Indira Gandhi, entered politics after brother Sanjay's death. Presided over Bofors scandal and Bhopal aftermath. Assassinated in 1991 by LTTE suicide bomber.\n",
        ),
        p(
            "atal-bihari-vajpayee",
            "Atal Bihari Vajpayee",
            vec!["AB Vajpayee"],
            "Tenth Prime Minister of India (1996 briefly; 1998–2004). BJP co-founder. Conducted Pokhran II nuclear tests. Led India through Kargil War. Known for Agra Summit with Pakistan.\n",
        ),
        p(
            "narendra-modi",
            "Narendra Modi",
            vec!["NaMo"],
            "Fourteenth Prime Minister of India (2014–present). Former Chief Minister of Gujarat. Led BJP to decisive 2014 and 2019 majorities. Oversaw demonetization, GST, Article 370 revocation.\n",
        ),
        p(
            "manmohan-singh",
            "Manmohan Singh",
            vec![],
            "Thirteenth Prime Minister of India (2004–2014). As Finance Minister (1991) he architect of economic liberalization. Economist and technocrat. First Sikh PM of India.\n",
        ),
        p(
            "pv-narasimha-rao",
            "P.V. Narasimha Rao",
            vec!["PV Rao"],
            "Ninth Prime Minister of India (1991–1996). Led economic liberalization with Manmohan Singh. Managed Babri Masjid fallout. First PM from South India.\n",
        ),
        p(
            "sanjay-gandhi",
            "Sanjay Gandhi",
            vec![],
            "Son of Indira Gandhi; de facto power during Emergency. Ran controversial forced sterilization program. Died in plane crash 1980.\n",
        ),
        p(
            "anna-hazare",
            "Anna Hazare",
            vec![],
            "Social activist who led the 2011 anti-corruption movement demanding a Jan Lokpal Bill. His fast-unto-death in Delhi galvanized a national protest wave.\n",
        ),
        p(
            "arvind-kejriwal",
            "Arvind Kejriwal",
            vec![],
            "Founded Aam Aadmi Party (2012) after the Anna Hazare movement. Became Chief Minister of Delhi 2015. Known for anti-corruption platform.\n",
        ),
        // Parties
        party(
            "indian-national-congress",
            "Indian National Congress",
            vec!["INC", "Congress"],
            "Oldest political party of India. Led independence movement. Governed India for most of post-independence history until 1977. Repeatedly split (1969, 1978).\n",
        ),
        party(
            "bharatiya-janata-party",
            "Bharatiya Janata Party",
            vec!["BJP"],
            "Hindu nationalist party founded 1980 from Jan Sangh. Rose to national prominence under Advani's Rath Yatra (1990). Formed government 1998–2004 and 2014–present under Modi.\n",
        ),
        party(
            "janata-party",
            "Janata Party",
            vec![],
            "Coalition formed to defeat Congress in 1977 elections after Emergency. Won decisively; Morarji Desai became PM. Dissolved 1979 due to internal conflicts.\n",
        ),
        party(
            "communist-party-india-marxist",
            "Communist Party of India (Marxist)",
            vec!["CPI(M)", "CPM"],
            "Left party governing West Bengal 1977–2011. Major component of Left Front. Coalition partner in UPA I (2004–2008) before withdrawing over nuclear deal.\n",
        ),
        party(
            "aam-aadmi-party",
            "Aam Aadmi Party",
            vec!["AAP"],
            "Anti-corruption party founded by Arvind Kejriwal in 2012. Won Delhi assembly election 2015 in landslide. Governs Delhi; expanded to Punjab in 2022.\n",
        ),
        // Orgs
        org(
            "rss",
            "Rashtriya Swayamsevak Sangh",
            "Hindu nationalist volunteer organisation founded 1925. Parent organisation of BJP and multiple affiliated bodies (Sangh Parivar). Banned three times post-independence (1948, 1975, 1992).\n",
        ),
        org(
            "ltte",
            "Liberation Tigers of Tamil Eelam",
            "Sri Lankan Tamil separatist group. Carried out the suicide bombing assassination of Rajiv Gandhi in 1991.\n",
        ),
        // Institutions
        inst(
            "parliament-of-india",
            "Parliament of India",
            "Bicameral legislature: Lok Sabha (lower house) and Rajya Sabha (upper house). Meets in New Delhi.\n",
        ),
        inst(
            "supreme-court-of-india",
            "Supreme Court of India",
            "Apex judicial body. Located in New Delhi. Key rulings include Shah Bano case (1985), Kesavananda Bharati (1973, Basic Structure doctrine), and Section 377 reading-down (2018).\n",
        ),
        inst(
            "reserve-bank-of-india",
            "Reserve Bank of India",
            "Central bank of India, established 1935. Implements monetary policy; managed currency during demonetization 2016.\n",
        ),
        inst(
            "election-commission-of-india",
            "Election Commission of India",
            "Constitutional body conducting free and fair elections since 1950. First General Elections held 1951–52.\n",
        ),
        // Places
        place(
            "kashmir",
            "Jammu & Kashmir",
            vec!["J&K"],
            "Princely state whose accession to India in 1947 has been disputed by Pakistan. Former state split into two Union Territories in 2019 after Article 370 revocation.\n",
        ),
        place(
            "golden-temple",
            "Harmandir Sahib",
            vec!["Golden Temple"],
            "Holiest shrine in Sikhism, Amritsar. Site of Operation Blue Star (June 1984) where Indian Army flushed out militants led by Jarnail Singh Bhindranwale.\n",
        ),
        place(
            "pakistan",
            "Pakistan",
            vec![],
            "Nation born from Partition of British India on 1947-08-14. Has fought three wars with India (1947, 1965, 1971) and a limited conflict in Kargil (1999).\n",
        ),
        place(
            "ayodhya",
            "Ayodhya",
            vec![],
            "City in Uttar Pradesh. Site of Babri Masjid, demolished on 1992-12-06. Supreme Court awarded the disputed land to Hindu parties in 2019 for Ram temple construction.\n",
        ),
        place(
            "pokhran",
            "Pokhran",
            vec!["Pokharan"],
            "Test range in Rajasthan desert. Site of India's nuclear tests: Smiling Buddha (1974) and Operation Shakti (1998).\n",
        ),
    ]
}

// ── Concepts ─────────────────────────────────────────────────────────────────

fn concepts() -> Vec<Node> {
    let c = |id: &str, name: &str, tags: Vec<&str>, body: &str| {
        Node::Concept(Concept {
            date: None,
            end_date: None,
            id: id.to_string(),
            name: name.to_string(),
            tags: tags.into_iter().map(|s| s.to_string()).collect(),
            links: vec![],
            body: body.to_string(),
            color: None,
            extra: BTreeMap::new(),
        })
    };
    vec![
        c(
            "secularism-india",
            "Secularism (Indian)",
            vec!["constitution", "india"],
            "Indian constitutional secularism differs from Western models: the state does not favour or disfavour any religion, but actively engages with all (e.g., codifying personal laws by religion). Enshrined in the Preamble after 42nd Amendment (1976).\n",
        ),
        c(
            "non-alignment",
            "Non-Alignment Movement",
            vec!["foreign-policy", "cold-war", "india"],
            "Foreign policy doctrine championed by Nehru, Tito, and Nasser. India avoided formal alliances with either the US or USSR bloc during the Cold War. Founded at Bandung Conference (1955).\n",
        ),
        c(
            "emergency-rule",
            "Emergency Rule (India)",
            vec!["constitution", "democracy", "india"],
            "Article 352 of the Indian Constitution allows the President to proclaim Emergency. Imposed by Indira Gandhi 1975–1977. Fundamental rights suspended; press censored; mass arrests of opposition.\n",
        ),
        c(
            "economic-liberalization-india",
            "Economic Liberalization (1991)",
            vec!["economy", "india"],
            "Dismantling of the License Raj: reduction of import tariffs, end of industrial licensing, foreign investment liberalization, privatization. Triggered by 1991 balance-of-payments crisis; implemented by FM Manmohan Singh under PM Narasimha Rao.\n",
        ),
        c(
            "hindu-nationalism",
            "Hindu Nationalism",
            vec!["ideology", "india"],
            "Political ideology (Hindutva) holding that India is fundamentally a Hindu nation. Articulated by V.D. Savarkar. Organizational home in RSS and political expression in BJP. Contrasts with Congress secularism.\n",
        ),
        c(
            "license-raj",
            "License Raj",
            vec!["economy", "india"],
            "Elaborate system of licences, regulations and accompanying bureaucracy required to set up and run businesses in India from independence to liberalization (1947–1991). Blamed for low growth rates.\n",
        ),
        c(
            "partition-violence",
            "Partition Violence (1947)",
            vec!["india", "pakistan", "communal"],
            "Communal massacres accompanying the 1947 Partition displaced 10–20 million people and killed an estimated 200,000–2,000,000. Largest forced migration in human history.\n",
        ),
        c(
            "article-370",
            "Article 370",
            vec!["constitution", "kashmir", "india"],
            "Constitutional provision granting Jammu & Kashmir special autonomous status. Abrogated by the Modi government on 2019-08-05; J&K bifurcated into two Union Territories.\n",
        ),
        c(
            "nuclear-deterrence-india",
            "India's Nuclear Doctrine",
            vec!["defence", "india", "nuclear"],
            "No-first-use policy declared after Pokhran II (1998). Credible minimum deterrence. India is not a signatory to the Nuclear Non-Proliferation Treaty.\n",
        ),
        c(
            "basic-structure-doctrine",
            "Basic Structure Doctrine",
            vec!["constitution", "india"],
            "Supreme Court ruling in Kesavananda Bharati v. State of Kerala (1973): Parliament cannot amend the Constitution to destroy its basic structure (democracy, secularism, fundamental rights). Invoked to strike down Emergency-era amendments.\n",
        ),
    ]
}

// ── Documents ─────────────────────────────────────────────────────────────────

fn documents() -> Vec<Node> {
    vec![
        Node::Document(Document {
            id: "tryst-with-destiny".to_string(),
            title: "Tryst with Destiny".to_string(),
            url: None,
            archived_url: None,
            file_path: None,
            published_date: Some(edtf("1947-08-14")),
            source: Some("Jawaharlal Nehru".to_string()),
            tags: vec!["india".to_string(), "independence".to_string()],
            links: vec![
                link("jawaharlal-nehru", Relation::Involves),
                link("india-independence", Relation::Concerns),
            ],
            body: "Speech delivered by Nehru to the Constituent Assembly at midnight on the eve of independence. \"At the stroke of the midnight hour, when the world sleeps, India will awake to life and freedom.\"\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Document(Document {
            id: "constitution-of-india".to_string(),
            title: "Constitution of India".to_string(),
            url: None,
            archived_url: None,
            file_path: None,
            published_date: Some(edtf("1950-01-26")),
            source: Some("Constituent Assembly of India".to_string()),
            tags: vec!["india".to_string(), "constitution".to_string(), "law".to_string()],
            links: vec![
                link("br-ambedkar", Relation::Involves),
                link("india-becomes-republic", Relation::Concerns),
                link("secularism-india", Relation::Concerns),
                link("basic-structure-doctrine", Relation::Concerns),
            ],
            body: "The supreme law of India. Came into force 1950-01-26. Longest written constitution of any sovereign nation. Drafted by the Constituent Assembly under Dr. Ambedkar's chairmanship.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Document(Document {
            id: "pokhran-ii-announcement".to_string(),
            title: "India's Nuclear Tests — Official Statement (1998)".to_string(),
            url: None,
            archived_url: None,
            file_path: None,
            published_date: Some(edtf("1998-05-11")),
            source: Some("Government of India".to_string()),
            tags: vec!["india".to_string(), "nuclear".to_string()],
            links: vec![
                link("pokhran-ii", Relation::Concerns),
                link("atal-bihari-vajpayee", Relation::Involves),
                link("nuclear-deterrence-india", Relation::Concerns),
            ],
            body: "Official statement announcing the successful conduct of five nuclear tests at Pokhran. Vajpayee declared India a nuclear weapons state. Triggered international sanctions led by the US.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Document(Document {
            id: "demonetization-speech-2016".to_string(),
            title: "Demonetization Address to the Nation — Modi (2016)".to_string(),
            url: None,
            archived_url: None,
            file_path: None,
            published_date: Some(edtf("2016-11-08")),
            source: Some("Narendra Modi".to_string()),
            tags: vec!["india".to_string(), "economy".to_string()],
            links: vec![
                link("narendra-modi", Relation::Involves),
                link("demonetization-2016", Relation::Concerns),
                link("reserve-bank-of-india", Relation::Involves),
            ],
            body: "Prime Minister Modi's surprise televised address announcing withdrawal of ₹500 and ₹1000 currency notes, effective midnight. Aimed at curbing black money, counterfeiting, and corruption.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
    ]
}

// ── Events ────────────────────────────────────────────────────────────────────

fn events() -> Vec<Node> {
    vec![
        Node::Event(Event {
            id: "partition-of-india".to_string(),
            title: "Partition of British India".to_string(),
            date: point("1947-08-14"),
            tags: vec!["india".to_string(), "pakistan".to_string(), "independence".to_string()],
            concepts: vec!["partition-violence".to_string()],
            links: vec![
                link("pakistan", Relation::Involves),
                link("indian-national-congress", Relation::Involves),
            link("india-independence", Relation::Causes)],
            body: "British India partitioned into two dominions — India and Pakistan — along religious lines per the Mountbatten Plan. Punjab and Bengal divided. 10–20 million displaced; up to 2 million killed in communal violence.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "india-independence".to_string(),
            title: "Independence of India".to_string(),
            date: point("1947-08-15"),
            tags: vec!["india".to_string(), "independence".to_string(), "milestone".to_string()],
            concepts: vec!["secularism-india".to_string()],
            links: vec![
                link("indian-national-congress", Relation::Involves),
                link("parliament-of-india", Relation::Involves),
                            link("jawaharlal-nehru", Relation::Involves),
                link("tryst-with-destiny", Relation::Concerns),
            ],
            body: "India becomes independent from British rule at midnight. Jawaharlal Nehru delivers the \"Tryst with Destiny\" speech to the Constituent Assembly.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "gandhi-assassination".to_string(),
            title: "Assassination of Mahatma Gandhi".to_string(),
            date: point("1948-01-30"),
            tags: vec!["india".to_string(), "assassination".to_string()],
            concepts: vec!["hindu-nationalism".to_string()],
            links: vec![
                link("rss", Relation::Involves),
            link("mahatma-gandhi", Relation::Involves)],
            body: "Gandhi shot three times at point-blank range by Nathuram Godse at Birla House, New Delhi. Godse, a Hindu nationalist, opposed Gandhi's stance on Partition and Muslim rights. RSS was briefly banned following the assassination.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "india-becomes-republic".to_string(),
            title: "India becomes a Republic".to_string(),
            date: point("1950-01-26"),
            tags: vec!["india".to_string(), "constitution".to_string(), "milestone".to_string()],
            concepts: vec!["secularism-india".to_string(), "basic-structure-doctrine".to_string()],
            links: vec![
                link("parliament-of-india", Relation::Involves),
                            link("br-ambedkar", Relation::Involves),
                link("constitution-of-india", Relation::Concerns),
            ],
            body: "Constitution of India comes into force. India becomes a sovereign, democratic republic. Dr. Rajendra Prasad becomes first President. January 26 observed as Republic Day.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "patel-death".to_string(),
            title: "Death of Sardar Vallabhbhai Patel".to_string(),
            date: point("1950-12-15"),
            tags: vec!["india".to_string()],
            concepts: vec![],
            links: vec![link("vallabhbhai-patel", Relation::Involves)],
            body: "Sardar Patel, the Iron Man of India and architect of national integration, dies of a heart attack in Bombay. He had already unified 562 princely states before his death.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "first-general-elections".to_string(),
            title: "First General Elections of India".to_string(),
            date: range("1951-10-25", "1952-02-21"),
            tags: vec!["india".to_string(), "elections".to_string()],
            concepts: vec![],
            links: vec![
                link("election-commission-of-india", Relation::Involves),
                link("indian-national-congress", Relation::Involves),
            ],
            body: "World's largest democratic exercise at the time. 173 million eligible voters. Congress wins 364 of 489 Lok Sabha seats. Nehru returns as PM. Held in multiple phases over four months.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "states-reorganization".to_string(),
            title: "States Reorganisation Act".to_string(),
            date: point("1956-11-01"),
            tags: vec!["india".to_string(), "federalism".to_string()],
            concepts: vec![],
            links: vec![
                link("parliament-of-india", Relation::Involves),
            link("jawaharlal-nehru", Relation::Involves)],
            body: "Redrew state boundaries along linguistic lines following the States Reorganisation Commission report. Created Andhra Pradesh, Kerala, Karnataka; reorganized Punjab, Bombay, and others. 14 states and 6 union territories formed.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "sino-indian-war".to_string(),
            title: "Sino-Indian War".to_string(),
            date: range("1962-10-20", "1962-11-21"),
            tags: vec!["india".to_string(), "war".to_string(), "china".to_string()],
            concepts: vec!["non-alignment".to_string()],
            links: vec![
                link("jawaharlal-nehru", Relation::Involves),
            link("nehru-death", Relation::Causes)],
            body: "China invaded disputed border areas in Ladakh and NEFA (now Arunachal Pradesh). Indian forces suffered heavy losses. China declared unilateral ceasefire. Humiliation severely damaged Nehru's standing and health.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "nehru-death".to_string(),
            title: "Death of Jawaharlal Nehru".to_string(),
            date: point("1964-05-27"),
            tags: vec!["india".to_string(), "death".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
                            link("jawaharlal-nehru", Relation::Involves),
                link_note("lal-bahadur-shastri-pm", Relation::Causes, "succession of power"),
            ],
            body: "Nehru dies in office after a series of strokes. He had been weakened since the 1962 China war. Marked the end of an era; debate over succession galvanized Congress factions.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "lal-bahadur-shastri-pm".to_string(),
            title: "Lal Bahadur Shastri becomes Prime Minister".to_string(),
            date: point("1964-06-09"),
            tags: vec!["india".to_string(), "politics".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            link("lal-bahadur-shastri", Relation::Involves)],
            body: "Shastri elected by Congress Parliamentary Party as Nehru's successor. Known for simplicity and moral authority. Led India during the 1965 Pakistan war with the slogan \"Jai Jawan Jai Kisan.\"\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "indo-pak-war-1965".to_string(),
            title: "Indo-Pakistani War of 1965".to_string(),
            date: range("1965-08-05", "1965-09-23"),
            tags: vec!["india".to_string(), "pakistan".to_string(), "war".to_string()],
            concepts: vec![],
            links: vec![
                link("lal-bahadur-shastri", Relation::Involves),
                link("pakistan", Relation::Involves),
            link("shastri-death", Relation::Causes)],
            body: "Pakistan launched Operation Gibraltar to infiltrate Kashmir. India responded with a full-scale assault across the international border toward Lahore. Ended in UN-mediated ceasefire. Tashkent Declaration signed under Soviet mediation.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "shastri-death".to_string(),
            title: "Death of Lal Bahadur Shastri".to_string(),
            date: point("1966-01-11"),
            tags: vec!["india".to_string(), "death".to_string()],
            concepts: vec![],
            links: vec![
                link("lal-bahadur-shastri", Relation::Involves),
                link("indira-gandhi-first-pm", Relation::Causes),
            ],
            body: "Shastri died in Tashkent, Uzbekistan, hours after signing the Tashkent Agreement with Pakistan. Cause: cardiac arrest, though conspiracy theories persist. Sudden death triggered a succession crisis.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "indira-gandhi-first-pm".to_string(),
            title: "Indira Gandhi becomes Prime Minister".to_string(),
            date: point("1966-01-19"),
            tags: vec!["india".to_string(), "politics".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            link("indira-gandhi", Relation::Involves)],
            body: "Elected by Congress Parliamentary Party after internal power struggle between the 'Syndicate' bosses who favoured her as a pliable figurehead. She proved far more decisive than expected.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "congress-split-1969".to_string(),
            title: "Congress Party Split".to_string(),
            date: point("1969-11-12"),
            tags: vec!["india".to_string(), "congress".to_string(), "politics".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            link("indira-gandhi", Relation::Involves)],
            body: "Indira Gandhi expelled from Congress by the Syndicate; her faction (Congress-R) won majority support. The split ended the dominance of the old Congress bosses and concentrated power in Indira's hands. She won the 1971 election by a landslide on the \"Garibi Hatao\" platform.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "bangladesh-liberation-war".to_string(),
            title: "Bangladesh Liberation War".to_string(),
            date: range("1971-03-26", "1971-12-16"),
            tags: vec!["india".to_string(), "pakistan".to_string(), "war".to_string(), "bangladesh".to_string()],
            concepts: vec![],
            links: vec![
                link("pakistan", Relation::Involves),
                            link("indira-gandhi", Relation::Involves),
                link_note("pokhran-i", Relation::Causes, "military confidence boost led to nuclear programme acceleration"),
            ],
            body: "Pakistani military crackdown on East Pakistan triggered mass atrocities and 10 million refugees into India. India intervened militarily in December 1971. Pakistan surrendered on 1971-12-16; Bangladesh created. India's greatest military victory and Indira's political zenith.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "pokhran-i".to_string(),
            title: "Pokhran I — Smiling Buddha Nuclear Test".to_string(),
            date: point("1974-05-18"),
            tags: vec!["india".to_string(), "nuclear".to_string(), "defence".to_string()],
            concepts: vec!["nuclear-deterrence-india".to_string()],
            links: vec![
                link("pokhran", Relation::Involves),
                            link("indira-gandhi", Relation::Involves),
                link("pokhran-ii", Relation::Causes),
            ],
            body: "India conducted its first nuclear test — codename Smiling Buddha — at Pokhran, Rajasthan. Described officially as a \"peaceful nuclear explosion.\" Triggered US and Canadian sanctions. India became the sixth nation to test nuclear weapons.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "emergency-india".to_string(),
            title: "Emergency in India".to_string(),
            date: range("1975-06-25", "1977-03-21"),
            tags: vec!["india".to_string(), "emergency".to_string(), "democracy".to_string()],
            concepts: vec!["emergency-rule".to_string()],
            links: vec![
                link("sanjay-gandhi", Relation::Involves),
                link("indian-national-congress", Relation::Involves),
                            link("indira-gandhi", Relation::Involves),
                link_note("janata-party-victory-1977", Relation::Causes, "backlash against Emergency excesses"),
            ],
            body: "President's Rule proclaimed on Indira Gandhi's advice after Allahabad High Court convicted her of electoral malpractice. Press censored; 110,000+ arrested under MISA; fundamental rights suspended. Sanjay Gandhi ran forced sterilization and slum demolition campaigns. Lifted before 1977 elections, which Congress lost.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "janata-party-victory-1977".to_string(),
            title: "Janata Party Victory — End of Emergency".to_string(),
            date: point("1977-03-23"),
            tags: vec!["india".to_string(), "elections".to_string(), "democracy".to_string()],
            concepts: vec!["emergency-rule".to_string()],
            links: vec![
                link("indira-gandhi", Relation::Involves),
            link("janata-party", Relation::Involves)],
            body: "First-ever defeat of Congress at national level. Morarji Desai became Prime Minister. Indira Gandhi and Sanjay Gandhi lost their seats. The Janata government repealed Emergency laws but collapsed by 1979 due to internal squabbling.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "indira-gandhi-return-1980".to_string(),
            title: "Indira Gandhi Returns to Power".to_string(),
            date: point("1980-01-14"),
            tags: vec!["india".to_string(), "elections".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            link("indira-gandhi", Relation::Involves)],
            body: "Congress (I) wins 353 of 542 Lok Sabha seats in a massive landslide. Janata coalition's infighting and economic mismanagement drove voters back to Indira. Sanjay Gandhi died in a plane crash months later, June 1980.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "operation-blue-star".to_string(),
            title: "Operation Blue Star".to_string(),
            date: point("1984-06-06"),
            tags: vec!["india".to_string(), "punjab".to_string(), "sikh".to_string()],
            concepts: vec![],
            links: vec![
                link("golden-temple", Relation::Involves),
                            link("indira-gandhi", Relation::Involves),
                link("indira-gandhi-assassination", Relation::Causes),
            ],
            body: "Indian Army stormed the Golden Temple complex in Amritsar to flush out Sikh militant leader Jarnail Singh Bhindranwale and armed cadres. Bhindranwale killed. Heavy civilian and military casualties. Deeply alienated the Sikh community across India.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "indira-gandhi-assassination".to_string(),
            title: "Assassination of Indira Gandhi".to_string(),
            date: point("1984-10-31"),
            tags: vec!["india".to_string(), "assassination".to_string(), "death".to_string()],
            concepts: vec![],
            links: vec![
                link("indira-gandhi", Relation::Involves),
                link("anti-sikh-riots-1984", Relation::Causes),
                link("rajiv-gandhi-pm", Relation::Causes),
            ],
            body: "Indira Gandhi shot 31 times by her two Sikh bodyguards — Satwant Singh and Beant Singh — in retaliation for Operation Blue Star. She was taken to AIIMS but pronounced dead. Triggered nationwide anti-Sikh pogrom.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "anti-sikh-riots-1984".to_string(),
            title: "1984 Anti-Sikh Riots".to_string(),
            date: range("1984-11-01", "1984-11-04"),
            tags: vec!["india".to_string(), "communal".to_string(), "sikh".to_string()],
            concepts: vec!["partition-violence".to_string()],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            ],
            body: "After Indira Gandhi's assassination, Congress-aligned mobs systematically attacked Sikh communities in Delhi and other cities. 3,000–17,000 Sikhs killed. State machinery largely complicit. Conviction of Congress leader Sajjan Kumar in 2018.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "rajiv-gandhi-pm".to_string(),
            title: "Rajiv Gandhi becomes Prime Minister".to_string(),
            date: point("1984-10-31"),
            tags: vec!["india".to_string(), "politics".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            link("rajiv-gandhi", Relation::Involves)],
            body: "Sworn in hours after Indira Gandhi's death by President Zail Singh. Congress won massive 414-seat majority in December 1984 elections on sympathy wave.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "bhopal-disaster".to_string(),
            title: "Bhopal Gas Tragedy".to_string(),
            date: point("1984-12-03"),
            tags: vec!["india".to_string(), "disaster".to_string()],
            concepts: vec![],
            links: vec![],
            body: "Methyl isocyanate gas leak from Union Carbide India Limited pesticide plant in Bhopal. Killed an estimated 3,787–15,000 people immediately; 500,000+ exposed. Worst industrial disaster in history. CEO Warren Anderson fled India; never extradited.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "bofors-scandal".to_string(),
            title: "Bofors Scandal".to_string(),
            date: point("1987"),
            tags: vec!["india".to_string(), "corruption".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            link("rajiv-gandhi", Relation::Involves)],
            body: "Swedish Radio reported that Bofors AB paid kickbacks to Indian officials and politicians to win a ₹1,437 crore howitzer contract. Destroyed Rajiv Gandhi's \"Mr. Clean\" image. Contributed to Congress's 1989 defeat.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "rajiv-gandhi-assassination".to_string(),
            title: "Assassination of Rajiv Gandhi".to_string(),
            date: point("1991-05-21"),
            tags: vec!["india".to_string(), "assassination".to_string(), "death".to_string()],
            concepts: vec![],
            links: vec![
                link("ltte", Relation::Involves),
                            link("rajiv-gandhi", Relation::Involves),
                link("economic-liberalization-1991", Relation::Causes),
            ],
            body: "Rajiv Gandhi killed by LTTE suicide bomber Thenmozhi Rajaratnam (Dhanu) at an election rally in Sriperumbudur, Tamil Nadu. 14 others also died. Assassination occurred during 1991 general elections. Led to Congress sympathy win; Narasimha Rao became PM.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "economic-liberalization-1991".to_string(),
            title: "Economic Liberalization of India".to_string(),
            date: point("1991-07-24"),
            tags: vec!["india".to_string(), "economy".to_string(), "reform".to_string()],
            concepts: vec!["economic-liberalization-india".to_string(), "license-raj".to_string()],
            links: vec![
                link("manmohan-singh", Relation::Involves),
                link("pv-narasimha-rao", Relation::Involves),
            ],
            body: "Finance Minister Manmohan Singh's landmark budget dismantled the License Raj: industrial licensing abolished, import tariffs slashed, foreign investment liberalized. Triggered by a balance-of-payments crisis so severe India had airlifted gold to the Bank of England. GDP growth accelerated in subsequent years.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "babri-masjid-demolition".to_string(),
            title: "Demolition of Babri Masjid".to_string(),
            date: point("1992-12-06"),
            tags: vec!["india".to_string(), "communal".to_string(), "hindu-nationalism".to_string()],
            concepts: vec!["hindu-nationalism".to_string()],
            links: vec![
                link("rss", Relation::Involves),
                link("ayodhya", Relation::Involves),
                            link("bombay-riots-1992".to_string().as_str(), Relation::Causes),
                link("bharatiya-janata-party", Relation::Involves),
            ],
            body: "A 16th-century mosque in Ayodhya, claimed by Hindus as the birthplace of Ram, was demolished by a mob of 150,000 kar sevaks. BJP governments in UP, MP, HP, and Rajasthan dismissed. Triggered nationwide Hindu-Muslim riots and the 1993 Bombay bombings.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "bombay-riots-1992".to_string(),
            title: "Bombay Riots".to_string(),
            date: range("1992-12-07", "1993-01-26"),
            tags: vec!["india".to_string(), "communal".to_string()],
            concepts: vec![],
            links: vec![link("bombay-blasts-1993", Relation::Causes)],
            body: "Communal riots in Bombay following the Babri Masjid demolition. Shiv Sena implicated in organizing attacks on Muslims. 900 killed. Srikrishna Commission report (1998) named politicians and police complicit in the violence.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "bombay-blasts-1993".to_string(),
            title: "1993 Bombay Bombings".to_string(),
            date: point("1993-03-12"),
            tags: vec!["india".to_string(), "terrorism".to_string()],
            concepts: vec![],
            links: vec![],
            body: "13 coordinated explosions in Bombay killed 257 people. Orchestrated by Dawood Ibrahim's D-Company with ISI support, in retaliation for the Babri Masjid demolition and Bombay riots. India's deadliest terror attack at the time.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "pokhran-ii".to_string(),
            title: "Pokhran II — Operation Shakti".to_string(),
            date: range("1998-05-11", "1998-05-13"),
            tags: vec!["india".to_string(), "nuclear".to_string(), "defence".to_string()],
            concepts: vec!["nuclear-deterrence-india".to_string()],
            links: vec![
                link("pokhran", Relation::Involves),
                            link("atal-bihari-vajpayee", Relation::Involves),
                link("kargil-war", Relation::Causes),
            ],
            body: "India conducted five nuclear tests at Pokhran under Operation Shakti. Three tests on May 11 (Shakti-I through III) and two on May 13. PM Vajpayee declared India a nuclear weapons state. Pakistan conducted its own tests (Chagai) days later. US led international sanctions.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "kargil-war".to_string(),
            title: "Kargil War".to_string(),
            date: range("1999-05-03", "1999-07-26"),
            tags: vec!["india".to_string(), "pakistan".to_string(), "war".to_string(), "kashmir".to_string()],
            concepts: vec!["nuclear-deterrence-india".to_string()],
            links: vec![
                link("pakistan", Relation::Involves),
                link("kashmir", Relation::Involves),
                            link("atal-bihari-vajpayee", Relation::Involves),
            ],
            body: "Pakistani soldiers and militants seized Indian positions in the Kargil district of Ladakh. India launched Operation Vijay to recapture them. First conflict between two declared nuclear states. India recaptured most peaks; Pakistan forces withdrew. International pressure — including US — forced Pakistani retreat. Kargil Vijay Diwas observed on July 26.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "parliament-attack-2001".to_string(),
            title: "Attack on Indian Parliament".to_string(),
            date: point("2001-12-13"),
            tags: vec!["india".to_string(), "terrorism".to_string()],
            concepts: vec![],
            links: vec![
                link("parliament-of-india", Relation::Involves),
                link("pakistan", Relation::Involves),
            ],
            body: "Five armed gunmen attacked the Parliament of India complex in New Delhi. All attackers and 9 security personnel killed. Attack attributed to Lashkar-e-Taiba and Jaish-e-Mohammed. India mobilized troops to the border; nearly brought both nations to war.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "gujarat-riots-2002".to_string(),
            title: "2002 Gujarat Riots".to_string(),
            date: range("2002-02-27", "2002-03-29"),
            tags: vec!["india".to_string(), "communal".to_string(), "gujarat".to_string()],
            concepts: vec!["hindu-nationalism".to_string()],
            links: vec![
                link("bharatiya-janata-party", Relation::Involves),
            link("narendra-modi", Relation::Involves)],
            body: "Following the Godhra train burning that killed 59 Hindu pilgrims, widespread anti-Muslim violence erupted across Gujarat. 1,000–2,000 killed; 150,000 displaced. Narendra Modi was Chief Minister. SIT investigation (2012) found no prosecutable evidence against Modi directly. Remains deeply contested.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "upa-victory-2004".to_string(),
            title: "UPA Victory — Manmohan Singh becomes PM".to_string(),
            date: point("2004-05-13"),
            tags: vec!["india".to_string(), "elections".to_string()],
            concepts: vec![],
            links: vec![
                link("indian-national-congress", Relation::Involves),
            link("manmohan-singh", Relation::Involves)],
            body: "Congress-led UPA coalition unexpectedly defeated NDA. Sonia Gandhi declined the PM role due to \"inner voice\"; Manmohan Singh became PM. CPI(M) and Left Front provided outside support. Government fell short of Left's demands over the Indo-US nuclear deal in 2008.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "mumbai-attacks-2008".to_string(),
            title: "2008 Mumbai Terror Attacks (26/11)".to_string(),
            date: range("2008-11-26", "2008-11-29"),
            tags: vec!["india".to_string(), "terrorism".to_string(), "mumbai".to_string()],
            concepts: vec![],
            links: vec![
                link("pakistan", Relation::Involves),
            ],
            body: "10 Lashkar-e-Taiba gunmen carried out coordinated attacks across Mumbai: Taj Hotel, Oberoi, CST railway station, Nariman House, Cama Hospital. 166 killed, 300+ injured over 60 hours. Sole surviving attacker Ajmal Kasab captured and executed in 2012. India-Pakistan relations severely damaged.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "anna-hazare-movement".to_string(),
            title: "Anna Hazare Anti-Corruption Movement".to_string(),
            date: point("2011-08-16"),
            tags: vec!["india".to_string(), "civil-society".to_string(), "corruption".to_string()],
            concepts: vec![],
            links: vec![
                link("anna-hazare", Relation::Involves),
                link("arvind-kejriwal", Relation::Involves),
                link_note("aam-aadmi-party-founded", Relation::Causes, "Kejriwal channelled movement energy into party"),
            ],
            body: "Anna Hazare's fast-unto-death at Ramlila Maidan, Delhi demanding a strong Lokpal (anti-corruption ombudsman) bill. Massive nationwide support; government forced to partially concede. Movement energised Arvind Kejriwal who later founded AAP.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "nirbhaya-case".to_string(),
            title: "Delhi Gang Rape Case (Nirbhaya)".to_string(),
            date: point("2012-12-16"),
            tags: vec!["india".to_string(), "women".to_string(), "crime".to_string()],
            concepts: vec![],
            links: vec![
                link("supreme-court-of-india", Relation::Involves),
            ],
            body: "A 23-year-old woman (Nirbhaya) gang-raped on a bus in Delhi; died from injuries. Mass protests across India. Fast-tracked rape law amendments (Criminal Law Amendment Act 2013). Six convicted; four hanged March 2020.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "aam-aadmi-party-founded".to_string(),
            title: "Aam Aadmi Party Founded".to_string(),
            date: point("2012-11-26"),
            tags: vec!["india".to_string(), "politics".to_string()],
            concepts: vec![],
            links: vec![
                link("aam-aadmi-party", Relation::Involves),
                            link("arvind-kejriwal", Relation::Involves),
            ],
            body: "Arvind Kejriwal and associates from the India Against Corruption movement founded AAP. Won 28 of 70 Delhi assembly seats in December 2013 elections (first contest). Won 67 of 70 seats in 2015 landslide. Expanded to other states.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "modi-pm-2014".to_string(),
            title: "Narendra Modi becomes Prime Minister".to_string(),
            date: point("2014-05-26"),
            tags: vec!["india".to_string(), "elections".to_string(), "bjp".to_string()],
            concepts: vec!["hindu-nationalism".to_string()],
            links: vec![
                link("bharatiya-janata-party", Relation::Involves),
                            link("narendra-modi", Relation::Involves),
                link("demonetization-2016", Relation::Causes),
            ],
            body: "BJP wins 282 seats — first single-party majority since 1984. NDA total 336. Modi sworn in with grand ceremony; attended by SAARC leaders including Pakistan's Nawaz Sharif. Promised \"Sabka Saath, Sabka Vikas\" (Together for All, Development for All).\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "demonetization-2016".to_string(),
            title: "Demonetization of ₹500 and ₹1000 Notes".to_string(),
            date: point("2016-11-08"),
            tags: vec!["india".to_string(), "economy".to_string(), "currency".to_string()],
            concepts: vec![],
            links: vec![
                link("reserve-bank-of-india", Relation::Involves),
                            link("narendra-modi", Relation::Involves),
                link("demonetization-speech-2016", Relation::Concerns),
            ],
            body: "PM Modi announced the demonetization of ₹500 and ₹1000 banknotes effective midnight — eliminating 86% of currency in circulation overnight. Aimed at curbing black money, counterfeit notes, and terror funding. Long queues at ATMs. GDP growth dipped. RBI later reported 99.3% of notes returned — contradicting stated aims.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "gst-rollout-2017".to_string(),
            title: "GST Rollout".to_string(),
            date: point("2017-07-01"),
            tags: vec!["india".to_string(), "economy".to_string(), "tax".to_string()],
            concepts: vec!["economic-liberalization-india".to_string()],
            links: vec![
                link("parliament-of-india", Relation::Involves),
            link("narendra-modi", Relation::Involves)],
            body: "Goods and Services Tax replaced a patchwork of central and state taxes with a unified indirect tax. Launched in a midnight Parliament session. Created a single national market. Initial implementation challenged businesses due to compliance complexity; GST Council refined rates progressively.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "pulwama-attack".to_string(),
            title: "Pulwama Attack".to_string(),
            date: point("2019-02-14"),
            tags: vec!["india".to_string(), "terrorism".to_string(), "kashmir".to_string()],
            concepts: vec![],
            links: vec![
                link("pakistan", Relation::Involves),
                link("kashmir", Relation::Involves),
            link("balakot-airstrikes", Relation::Causes)],
            body: "Suicide bomber rammed a vehicle loaded with 300 kg of explosives into a CRPF convoy in Pulwama, J&K. 40 CRPF personnel killed. Jaish-e-Mohammed claimed responsibility. Triggered Indian airstrikes on Pakistani territory.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "balakot-airstrikes".to_string(),
            title: "Balakot Airstrikes".to_string(),
            date: point("2019-02-26"),
            tags: vec!["india".to_string(), "pakistan".to_string(), "military".to_string()],
            concepts: vec![],
            links: vec![
                link("pakistan", Relation::Involves),
            link("narendra-modi", Relation::Involves)],
            body: "Indian Air Force struck a Jaish-e-Mohammed training camp at Balakot, Khyber Pakhtunkhwa — first Indian airstrike on Pakistani soil since 1971. Pakistan retaliated next day; shot down one IAF MiG-21 and captured pilot Abhinandan Varthaman (returned within 60 hours).\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "article-370-revoked".to_string(),
            title: "Article 370 Revoked — J&K Bifurcated".to_string(),
            date: point("2019-08-05"),
            tags: vec!["india".to_string(), "kashmir".to_string(), "constitution".to_string()],
            concepts: vec!["article-370".to_string(), "hindu-nationalism".to_string()],
            links: vec![
                link("parliament-of-india", Relation::Involves),
                            link("narendra-modi", Relation::Involves),
                link("article-370", Relation::Concerns),
                link("kashmir", Relation::Involves),
            ],
            body: "Home Minister Amit Shah announced revocation of Article 370 (J&K special status) and bifurcation into two Union Territories: J&K and Ladakh. Communication blackout, thousands detained including mainstream politicians. Supreme Court upheld the revocation in December 2023.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "caa-passed".to_string(),
            title: "Citizenship Amendment Act Passed".to_string(),
            date: point("2019-12-11"),
            tags: vec!["india".to_string(), "citizenship".to_string(), "communal".to_string()],
            concepts: vec!["secularism-india".to_string(), "hindu-nationalism".to_string()],
            links: vec![
                link("parliament-of-india", Relation::Involves),
                link("narendra-modi", Relation::Involves),
                            link("caa-protests", Relation::Causes),
                link("secularism-india", Relation::Concerns),
            ],
            body: "CAA fast-tracks citizenship for persecuted religious minorities (Hindu, Sikh, Buddhist, Jain, Parsi, Christian) from Pakistan, Bangladesh, and Afghanistan — but excludes Muslims. Critics argued it violated constitutional secularism. Largest nationwide protests since independence followed.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "caa-protests".to_string(),
            title: "CAA-NRC Protests".to_string(),
            date: range("2019-12-15", "2020-03-24"),
            tags: vec!["india".to_string(), "protest".to_string(), "citizenship".to_string()],
            concepts: vec!["secularism-india".to_string()],
            links: vec![
                link("indian-national-congress", Relation::Involves),
                link("supreme-court-of-india", Relation::Involves),
            ],
            body: "Massive protests against CAA and feared NRC (National Register of Citizens) nationwide. Shaheen Bagh in Delhi became the iconic protest site — a women-led sit-in lasting 101 days. Delhi riots in February 2020 killed 53. Protests ended with COVID-19 lockdown March 2020.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "farmers-protest-2020".to_string(),
            title: "Farm Laws Protests".to_string(),
            date: range("2020-11-26", "2021-11-19"),
            tags: vec!["india".to_string(), "protest".to_string(), "agriculture".to_string()],
            concepts: vec![],
            links: vec![link("narendra-modi", Relation::Involves)],
            body: "Punjab and Haryana farmers besieged Delhi borders protesting three farm laws allowing private buyers and contract farming. Largest sustained protest in Indian history; 700+ farmers died during protests. Modi government repealed all three laws in November 2021 — rare policy reversal.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Event(Event {
            id: "modi-third-term-2024".to_string(),
            title: "Modi's Third Term — NDA Majority".to_string(),
            date: point("2024-06-09"),
            tags: vec!["india".to_string(), "elections".to_string(), "bjp".to_string()],
            concepts: vec![],
            links: vec![
                link("bharatiya-janata-party", Relation::Involves),
            link("narendra-modi", Relation::Involves)],
            body: "BJP won 240 seats — short of solo majority for the first time under Modi. NDA coalition with JDU and TDP secured 293. INDIA opposition bloc won 234 seats — stronger than expected. Modi sworn in for a third term, becoming only the second PM (after Nehru) to do so.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
    ]
}

// ── Claims ────────────────────────────────────────────────────────────────────

fn claims() -> Vec<Node> {
    vec![
        Node::Claim(Claim { date: None,
            id: "claim-nehru-socialism-hindrance".to_string(),
            statement: "Nehruvian socialism and the License Raj stunted India's economic growth for four decades.".to_string(),
            status: ClaimStatus::Contested,
            tags: vec!["india".to_string(), "economy".to_string()],
            links: vec![
                link("economic-liberalization-india", Relation::Concerns),
                link("license-raj", Relation::Concerns),
                link("jawaharlal-nehru", Relation::Involves),
            ],
            body: "Proponents cite India's sub-5% \"Hindu rate of growth\" 1947–1990. Critics note that Nehru inherited a deindustrialised colonial economy and that state-led investment built foundational institutions. Economic historians dispute the counterfactual.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Claim(Claim { date: None,
            id: "claim-emergency-justified".to_string(),
            statement: "Indira Gandhi's 1975 Emergency proclamation was driven primarily by personal political survival rather than any genuine national security threat.".to_string(),
            status: ClaimStatus::Supported,
            tags: vec!["india".to_string(), "emergency".to_string()],
            links: vec![
                link("emergency-india", Relation::Concerns),
                link("indira-gandhi", Relation::Involves),
            ],
            body: "The Allahabad High Court had voided Indira's 1971 election; she faced a popular JP Movement. The Emergency coincided with no external threat. The Shah Commission (1977) documented abuses. However, some argue the Jayaprakash Narayan movement was itself a threat to parliamentary democracy.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Claim(Claim { date: None,
            id: "claim-babri-supreme-court".to_string(),
            statement: "The Supreme Court's 2019 Ayodhya judgment was legally sound and not influenced by political pressure.".to_string(),
            status: ClaimStatus::Contested,
            tags: vec!["india".to_string(), "law".to_string(), "communal".to_string()],
            links: vec![
                link("babri-masjid-demolition", Relation::Concerns),
                link("supreme-court-of-india", Relation::Involves),
                link("ayodhya", Relation::Involves),
            ],
            body: "The court awarded the disputed land to Hindu litigants for Ram temple construction while awarding alternate land to Sunni Waqf Board. Admitted demolition was illegal crime but still awarded land to the benefiting party. Dissenting legal scholars called it a political settlement dressed as a verdict.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
        Node::Claim(Claim { date: None,
            id: "claim-demonetization-effective".to_string(),
            statement: "The 2016 demonetization achieved its stated goals of reducing black money and counterfeit currency.".to_string(),
            status: ClaimStatus::Refuted,
            tags: vec!["india".to_string(), "economy".to_string()],
            links: vec![
                link("demonetization-2016", Relation::Concerns),
                link("reserve-bank-of-india", Relation::Involves),
                link("narendra-modi", Relation::Involves),
            ],
            body: "RBI reported 99.3% of demonetized notes returned — suggesting most black money was deposited or laundered. Counterfeit ₹2000 notes appeared quickly. GDP growth fell from 8.4% to 7.1%. Former PM Manmohan Singh called it \"organised loot.\" Government shifted goal to digitisation, which did improve.\n".to_string(),
            color: None,
            extra: BTreeMap::new(),
        }),
    ]
}

// ── PM Lifespan Data ─────────────────────────────────────────────────────────
// Entities, birth/death events, and PM term range events for the Gantt view.

fn pm_entity(id: &str, name: &str, aliases: Vec<&str>, body: &str) -> Node {
    Node::Entity(Entity {
        id: id.to_string(),
        name: name.to_string(),
        aliases: aliases.into_iter().map(|s| s.to_string()).collect(),
        entity_type: EntityType::Person,
        birth_date: None,
        death_date: None,
        tags: vec![
            "india".to_string(),
            "politics".to_string(),
            "pm".to_string(),
        ],
        links: vec![],
        body: body.to_string(),
        color: None,
        extra: BTreeMap::new(),
    })
}

fn birth_ev(id: &str, name: &str, entity_id: &str, date_str: &str) -> Node {
    Node::Event(Event {
        id: id.to_string(),
        title: format!("Birth of {name}"),
        date: point(date_str),
        tags: vec!["india".to_string(), "birth".to_string()],
        concepts: vec![],
        links: vec![link(entity_id, Relation::Involves)],
        body: String::new(),
        color: None,
        extra: BTreeMap::new(),
    })
}

fn death_ev(id: &str, name: &str, entity_id: &str, date_str: &str, body: &str) -> Node {
    Node::Event(Event {
        id: id.to_string(),
        title: format!("Death of {name}"),
        date: point(date_str),
        tags: vec!["india".to_string(), "death".to_string()],
        concepts: vec![],
        links: vec![link(entity_id, Relation::Involves)],
        body: body.to_string(),
        color: None,
        extra: BTreeMap::new(),
    })
}

fn pm_term_ev(id: &str, title: &str, entity_id: &str, start: &str, end: Option<&str>) -> Node {
    let date = match end {
        Some(e) => range(start, e),
        None => EventDate::Range {
            start: edtf(start),
            end: None,
        },
    };
    Node::Event(Event {
        id: id.to_string(),
        title: title.to_string(),
        date,
        tags: vec![
            "india".to_string(),
            "pm-term".to_string(),
            "politics".to_string(),
        ],
        concepts: vec![],
        links: vec![link(entity_id, Relation::Involves)],
        body: String::new(),
        color: None,
        extra: BTreeMap::new(),
    })
}

fn pm_lifespan_nodes() -> Vec<Node> {
    let v: Vec<Node> = vec![
        // ── New PM entities not yet in the vault ─────────────────────────────
        pm_entity(
            "morarji-desai",
            "Morarji Desai",
            vec![],
            "Fourth Prime Minister of India (1977–1979). Led the Janata Party coalition that defeated Indira Gandhi post-Emergency. Born 1896-02-29; died 1995-04-10.\n",
        ),
        pm_entity(
            "charan-singh",
            "Charan Singh",
            vec![],
            "Fifth Prime Minister of India (1979–1980). Led a brief caretaker government after the Janata Party collapsed. Farmer leader from Uttar Pradesh. Born 1902-12-23; died 1987-05-29.\n",
        ),
        pm_entity(
            "vp-singh",
            "V.P. Singh",
            vec!["Vishwanath Pratap Singh"],
            "Seventh Prime Minister of India (1989–1990). Implemented the Mandal Commission recommendations on OBC reservations, triggering nationwide controversy. Born 1931-06-25; died 2008-11-27.\n",
        ),
        pm_entity(
            "chandra-shekhar",
            "Chandra Shekhar",
            vec![],
            "Eighth Prime Minister of India (1990–1991). Led a minority government with Congress support. Born 1927-07-01; died 2007-07-08.\n",
        ),
        pm_entity(
            "hd-deve-gowda",
            "H.D. Deve Gowda",
            vec!["HD Deve Gowda"],
            "Eleventh Prime Minister of India (1996–1997). Led the United Front coalition government. Former Chief Minister of Karnataka. Born 1933-05-18.\n",
        ),
        pm_entity(
            "ik-gujral",
            "I.K. Gujral",
            vec!["Inder Kumar Gujral"],
            "Twelfth Prime Minister of India (1997–1998). Architect of the Gujral Doctrine — India's non-reciprocal goodwill policy toward smaller neighbours. Born 1919-12-04; died 2012-11-30.\n",
        ),
        // ── Birth events ─────────────────────────────────────────────────────
        birth_ev(
            "nehru-birth",
            "Jawaharlal Nehru",
            "jawaharlal-nehru",
            "1889-11-14",
        ),
        birth_ev(
            "shastri-birth",
            "Lal Bahadur Shastri",
            "lal-bahadur-shastri",
            "1904-10-02",
        ),
        birth_ev(
            "indira-birth",
            "Indira Gandhi",
            "indira-gandhi",
            "1917-11-19",
        ),
        birth_ev(
            "morarji-birth",
            "Morarji Desai",
            "morarji-desai",
            "1896-02-29",
        ),
        birth_ev(
            "charan-singh-birth",
            "Charan Singh",
            "charan-singh",
            "1902-12-23",
        ),
        birth_ev("rajiv-birth", "Rajiv Gandhi", "rajiv-gandhi", "1944-08-20"),
        birth_ev("vp-singh-birth", "V.P. Singh", "vp-singh", "1931-06-25"),
        birth_ev(
            "chandra-shekhar-birth",
            "Chandra Shekhar",
            "chandra-shekhar",
            "1927-07-01",
        ),
        birth_ev(
            "pv-rao-birth",
            "P.V. Narasimha Rao",
            "pv-narasimha-rao",
            "1921-06-28",
        ),
        birth_ev(
            "vajpayee-birth",
            "Atal Bihari Vajpayee",
            "atal-bihari-vajpayee",
            "1924-12-25",
        ),
        birth_ev(
            "deve-gowda-birth",
            "H.D. Deve Gowda",
            "hd-deve-gowda",
            "1933-05-18",
        ),
        birth_ev("gujral-birth", "I.K. Gujral", "ik-gujral", "1919-12-04"),
        birth_ev(
            "manmohan-birth",
            "Manmohan Singh",
            "manmohan-singh",
            "1932-09-26",
        ),
        birth_ev("modi-birth", "Narendra Modi", "narendra-modi", "1950-09-17"),
        // ── Death events (for PMs without existing death events) ─────────────
        death_ev(
            "morarji-death",
            "Morarji Desai",
            "morarji-desai",
            "1995-04-10",
            "Died aged 99 in Mumbai. Oldest serving PM of India. Held office 1977–1979.\n",
        ),
        death_ev(
            "charan-singh-death",
            "Charan Singh",
            "charan-singh",
            "1987-05-29",
            "Died in New Delhi. Served as PM for less than a year (1979–1980) without ever facing Parliament.\n",
        ),
        death_ev(
            "vp-singh-death",
            "V.P. Singh",
            "vp-singh",
            "2008-11-27",
            "Died in New Delhi of complications from kidney disease and blood cancer. His Mandal Commission implementation remains one of India's most consequential and controversial policy decisions.\n",
        ),
        death_ev(
            "chandra-shekhar-death",
            "Chandra Shekhar",
            "chandra-shekhar",
            "2007-07-08",
            "Died in New Delhi. Led a government of only 64 MPs, supported from outside by Congress.\n",
        ),
        death_ev(
            "pv-rao-death",
            "P.V. Narasimha Rao",
            "pv-narasimha-rao",
            "2004-12-23",
            "Died in New Delhi. Presided over India's economic liberalization (1991) with Finance Minister Manmohan Singh. First PM from South India.\n",
        ),
        death_ev(
            "vajpayee-death",
            "Atal Bihari Vajpayee",
            "atal-bihari-vajpayee",
            "2018-08-16",
            "Died in New Delhi after a prolonged illness. BJP co-founder and three-time PM. Known for Pokhran II nuclear tests, Kargil War leadership, and the Lahore Bus Yatra initiative with Pakistan.\n",
        ),
        death_ev(
            "gujral-death",
            "I.K. Gujral",
            "ik-gujral",
            "2012-11-30",
            "Died in Gurgaon. Formulated the Gujral Doctrine: India gives more and asks less from smaller SAARC neighbours.\n",
        ),
        death_ev(
            "manmohan-death",
            "Manmohan Singh",
            "manmohan-singh",
            "2024-12-26",
            "Died in New Delhi aged 92. First Sikh PM; served two terms (2004–2014). Architect of 1991 liberalization as Finance Minister. Awarded Bharat Ratna 1987.\n",
        ),
        // ── PM term range events ──────────────────────────────────────────────
        pm_term_ev(
            "nehru-pm-term",
            "Nehru PM Term",
            "jawaharlal-nehru",
            "1947-08-15",
            Some("1964-05-27"),
        ),
        pm_term_ev(
            "shastri-pm-term",
            "Shastri PM Term",
            "lal-bahadur-shastri",
            "1964-06-09",
            Some("1966-01-11"),
        ),
        pm_term_ev(
            "indira-pm-term-1",
            "Indira Gandhi PM Term 1",
            "indira-gandhi",
            "1966-01-24",
            Some("1977-03-24"),
        ),
        pm_term_ev(
            "morarji-pm-term",
            "Morarji Desai PM Term",
            "morarji-desai",
            "1977-03-24",
            Some("1979-07-28"),
        ),
        pm_term_ev(
            "charan-singh-pm-term",
            "Charan Singh PM Term",
            "charan-singh",
            "1979-07-28",
            Some("1980-01-14"),
        ),
        pm_term_ev(
            "indira-pm-term-2",
            "Indira Gandhi PM Term 2",
            "indira-gandhi",
            "1980-01-14",
            Some("1984-10-31"),
        ),
        pm_term_ev(
            "rajiv-pm-term",
            "Rajiv Gandhi PM Term",
            "rajiv-gandhi",
            "1984-10-31",
            Some("1989-12-02"),
        ),
        pm_term_ev(
            "vp-singh-pm-term",
            "V.P. Singh PM Term",
            "vp-singh",
            "1989-12-02",
            Some("1990-11-10"),
        ),
        pm_term_ev(
            "chandra-shekhar-pm-term",
            "Chandra Shekhar PM Term",
            "chandra-shekhar",
            "1990-11-10",
            Some("1991-06-21"),
        ),
        pm_term_ev(
            "pv-rao-pm-term",
            "Narasimha Rao PM Term",
            "pv-narasimha-rao",
            "1991-06-21",
            Some("1996-05-16"),
        ),
        // Vajpayee: three separate terms
        pm_term_ev(
            "vajpayee-pm-term-1",
            "Vajpayee PM Term 1",
            "atal-bihari-vajpayee",
            "1996-05-16",
            Some("1996-06-01"),
        ), // 13 days
        pm_term_ev(
            "deve-gowda-pm-term",
            "Deve Gowda PM Term",
            "hd-deve-gowda",
            "1996-06-01",
            Some("1997-04-21"),
        ),
        pm_term_ev(
            "gujral-pm-term",
            "Gujral PM Term",
            "ik-gujral",
            "1997-04-21",
            Some("1998-03-19"),
        ),
        pm_term_ev(
            "vajpayee-pm-term-2",
            "Vajpayee PM Term 2",
            "atal-bihari-vajpayee",
            "1998-03-19",
            Some("1999-04-17"),
        ), // lost confidence vote by 1 vote
        pm_term_ev(
            "vajpayee-pm-term-3",
            "Vajpayee PM Term 3",
            "atal-bihari-vajpayee",
            "1999-10-13",
            Some("2004-05-22"),
        ),
        pm_term_ev(
            "manmohan-pm-term-1",
            "Manmohan Singh PM Term 1",
            "manmohan-singh",
            "2004-05-22",
            Some("2009-05-22"),
        ),
        pm_term_ev(
            "manmohan-pm-term-2",
            "Manmohan Singh PM Term 2",
            "manmohan-singh",
            "2009-05-22",
            Some("2014-05-26"),
        ),
        pm_term_ev(
            "modi-pm-term-1",
            "Modi PM Term 1",
            "narendra-modi",
            "2014-05-26",
            Some("2019-05-30"),
        ),
        pm_term_ev(
            "modi-pm-term-2",
            "Modi PM Term 2",
            "narendra-modi",
            "2019-05-30",
            Some("2024-06-09"),
        ),
        pm_term_ev(
            "modi-pm-term-3",
            "Modi PM Term 3",
            "narendra-modi",
            "2024-06-09",
            None,
        ), // ongoing
    ];
    v
}

// ── Public entry point ─────────────────────────────────────────────────────────

pub fn india_nodes() -> Vec<Node> {
    let mut nodes = Vec::new();
    nodes.extend(entities());
    nodes.extend(concepts());
    nodes.extend(documents());
    nodes.extend(events());
    nodes.extend(claims());
    nodes.extend(pm_lifespan_nodes());
    nodes
}
