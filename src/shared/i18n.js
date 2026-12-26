export const TEXT = {
  en: {
    appName: 'FirstRide',
    tagline: 'First hospital guidance after a road crash',
    sampleBadge: 'SAMPLE DATA',
    lastChecked: 'List last checked',
    langSwitch: 'தமிழ்',
    voiceOn: 'Voice: ON',
    voiceOff: 'Voice: OFF',
    voiceRead: 'Read aloud',
    offlineBanner: 'Offline mode: using saved hospital list & straight-line estimates.',
    savedListBtn: 'Saved hospital list',
    hospitalViewLink: 'Hospital Screen',
    driverViewLink: 'Driver Screen',
    back: 'Back',
    startOver: 'Start over',

    // Step 0: Call 108
    call108Title: 'Call 108 Emergency First',
    call108Button: 'Call 108 Now',
    call108Sub: 'Free emergency ambulance & medical operator',
    advice1: 'Follow what the 108 operator tells you.',
    advice2: 'If an ambulance is coming, wait where you are.',
    advice3: 'Do not move an injured person unless they are in immediate danger (fire, traffic, fuel leak).',
    proceedDriveBtn: 'I am driving them — Find Hospital',

    // Location
    locTitle: 'Where are you right now?',
    locSubtitle: 'Used only to measure travel time to hospitals. Nothing is saved.',
    locUseGps: 'Use my GPS location',
    locGpsLoading: 'Getting GPS location...',
    locGpsFailed: 'GPS did not respond. Please pick or type your area below.',
    locTypeLabel: 'Or type an area or coordinates (lat, lng)',
    locTypePlaceholder: 'e.g. Guindy, Velachery, Porur, or 13.01, 80.22',
    locTypeButton: 'Use typed location',
    locTypeNotFound: 'Area not found in sample list. Pick one below or type lat, lng.',
    locPickLabel: 'Or tap a nearby sample area:',
    locSelectedPrefix: 'Location set:',
    locChange: 'Change location',

    // Questions
    stepOf: 'Question {n} of 3',
    yes: 'Yes',
    no: 'No',
    unsure: 'Not sure',
    unsureNote: '"Not sure" is treated safely as urgent.',

    q1Title: 'Is the person breathing normally?',
    q1Hint: 'Look at their chest rising and falling calmly. Gasping is not normal breathing.',
    q2Title: 'Is the person awake?',
    q2Hint: 'Do they open their eyes or respond when you speak gently?',
    q3Title: 'Is there heavy bleeding?',
    q3Hint: 'Blood soaking clothes quickly or pooling on the ground.',

    // Immediate emergency instructions
    cprAlertTitle: 'GET CPR HELP FROM 108 NOW',
    cprAlertBody: 'Keep 108 on speakerphone so the operator can guide CPR. Head to the nearest emergency hospital immediately.',
    bleedingAlertTitle: 'PRESS FIRMLY ON THE WOUND',
    bleedingAlertBody: 'Use a clean cloth or bandage and press straight down firmly without lifting.',

    // Result screen
    resultTitle: 'Go to this hospital',
    resultSubCpr: 'Nearest emergency hospital (get CPR help from 108 now)',
    travelTimeOsrm: '{min} min by road (OSRM)',
    travelTimeStraight: '~{min} min est. ({km} km straight-line — map routing unavailable)',
    reasonHeading: 'Why this hospital',
    navigateBtn: 'Navigate',
    callHospitalBtn: 'Call Hospital',
    smsHospitalBtn: 'Send SMS Alert',
    smsNotice: 'SMS opens your phone messaging app with location and observed signs (no names, no diagnosis).',
    doctorReviewNote: 'Note: The 20-minute extra travel limit is configurable and needs doctor review for your area.',

    // Alert status on Driver screen
    alertSending: 'Notifying hospital...',
    alertWaiting: 'Hospital alerted — waiting for reply ({sec}s)',
    alertReady: 'Hospital confirmed: READY for your arrival',
    alertCantTake: 'Previous hospital could not take the patient. Switched to next hospital:',
    alertTimeout: 'No reply in 30 seconds — please phone the hospital directly and keep going.',
    alertOffline: 'Offline: could not notify hospital over internet. Use Call or SMS below.',
    alertFailed: 'Could not reach server — keep going and phone or SMS the hospital.',

    // Saved list view
    savedListTitle: 'Saved Sample Hospital List',
    savedListDesc: 'Works offline. These are SAMPLE hospitals for demonstration — no live bed availability is shown.',
    capEmergency: 'Emergency',
    capCT: 'CT Scan',
    capNeuro: 'Neurosurgery',
    capSurgery: 'Surgery',
    capBlood: 'Blood Bank',

    // Hospital screen (/hospital)
    hospHeader: 'Hospital Incoming Alerts',
    hospSub: 'Live emergency desk view — no victim names or medical diagnosis shown',
    hospFilterAll: 'All Hospitals (Demo View)',
    hospFilterLabel: 'Desk view:',
    hospNoAlerts: 'No incoming road-crash alerts right now.',
    hospNoAlertsHint: 'Keep this screen open. New driver alerts will appear here automatically.',
    hospCondition: 'Observed signs',
    hospLocation: 'Driver location',
    hospTime: 'Alert time',
    hospEta: 'Est. travel',
    hospBtnReady: 'Ready',
    hospBtnCantTake: "Can't take",
    hospStatusWaiting: 'Waiting ({sec}s left)',
    hospStatusReady: 'Confirmed Ready',
    hospStatusCantTake: "Marked Can't Take (driver rerouted)",
    hospStatusTimeout: 'No reply in 30s — driver told to phone & keep going',

    // Condition phrases (observations only, never diagnosis)
    condNotBreathing: 'Not breathing normally (CPR needed)',
    condNotAwake: 'Not awake',
    condBleeding: 'Heavy bleeding',
    condNoSerious: 'Breathing normally, awake, no heavy bleeding'
  },
  ta: {
    appName: 'FirstRide',
    tagline: 'சாலை விபத்தில் முதல் மருத்துவமனையைத் தேர்ந்தெடுக்க வழிகாட்டி',
    sampleBadge: 'மாதிரி தரவு (SAMPLE)',
    lastChecked: 'பட்டியல் சரிபார்க்கப்பட்ட தேதி',
    langSwitch: 'English',
    voiceOn: 'குரல்: இயக்கம்',
    voiceOff: 'குரல்: நிறுத்தம்',
    voiceRead: 'சத்தமாகப் படி',
    offlineBanner: 'ஆஃப்லைன் நிலை: சேமித்த மருத்துவமனை பட்டியல் & நேரடி தூரக் கணிப்பு.',
    savedListBtn: 'சேமித்த மருத்துவமனைகள்',
    hospitalViewLink: 'மருத்துவமனை திரை',
    driverViewLink: 'ஓட்டுநர் திரை',
    back: 'பின்செல்',
    startOver: 'மீண்டும் தொடங்கு',

    // Step 0: Call 108
    call108Title: 'முதலில் 108-ஐ அழைக்கவும்',
    call108Button: 'இப்போது 108-ஐ அழைக்கவும்',
    call108Sub: 'இலவச அவசர ஆம்புலன்ஸ் & மருத்துவ உதவி',
    advice1: '108 ஆபரேட்டர் சொல்வதை கவனமாகப் பின்பற்றுங்கள்.',
    advice2: 'ஆம்புலன்ஸ் வந்துகொண்டிருந்தால், அங்கேயே காத்திருங்கள்.',
    advice3: 'உடனடி ஆபத்து (தீ, போக்குவரத்து) இல்லாவிட்டால் காயமடைந்தவரை நகர்த்தாதீர்கள்.',
    proceedDriveBtn: 'நான் அழைத்துச் செல்கிறேன் — மருத்துவமனை தேடு',

    // Location
    locTitle: 'நீங்கள் இப்போது எங்கே இருக்கிறீர்கள்?',
    locSubtitle: 'மருத்துவமனை பயண நேரத்தைக் கணக்கிட மட்டுமே. எதுவும் சேமிக்கப்படாது.',
    locUseGps: 'என் GPS இடத்தைப் பயன்படுத்து',
    locGpsLoading: 'GPS இடம் கண்டறியப்படுகிறது...',
    locGpsFailed: 'GPS கிடைக்கவில்லை. கீழே உள்ள பகுதியைத் தேர்வு செய்யவும் அல்லது தட்டச்சு செய்யவும்.',
    locTypeLabel: 'அல்லது பகுதி பெயர் / ஆயத்தொலைவு (lat, lng) தட்டச்சு செய்யவும்',
    locTypePlaceholder: 'எ.கா. Guindy, Velachery, Porur அல்லது 13.01, 80.22',
    locTypeButton: 'இந்த இடத்தைப் பயன்படுத்து',
    locTypeNotFound: 'மாதிரி பட்டியலில் இடம் கிடைக்கவில்லை. கீழே தேர்வு செய்யவும்.',
    locPickLabel: 'அல்லது அருகிலுள்ள மாதிரி பகுதியைத் தொடவும்:',
    locSelectedPrefix: 'தேர்ந்தெடுத்த இடம்:',
    locChange: 'இடத்தை மாற்று',

    // Questions
    stepOf: 'கேள்வி {n} / 3',
    yes: 'ஆம்',
    no: 'இல்லை',
    unsure: 'உறுதியாகத் தெரியவில்லை',
    unsureNote: '"உறுதியாகத் தெரியவில்லை" என்பது பாதுகாப்பிற்காக அவசர நிலையாகக் கருதப்படும்.',

    q1Title: 'நபர் சாதாரணமாக மூச்சு விடுகிறாரா?',
    q1Hint: 'மார்பு சீராக மேலே கீழே செல்கிறதா என்று பாருங்கள். திணறல் சாதாரண மூச்சல்ல.',
    q2Title: 'நபர் விழித்திருக்கிறாரா?',
    q2Hint: 'மெதுவாகப் பேசும்போது கண் திறக்கிறாரா அல்லது பதில் அளிக்கிறாரா?',
    q3Title: 'அதிக இரத்தப்போக்கு உள்ளதா?',
    q3Hint: 'உடை விரைவாக நனைகிறதா அல்லது தரையில் இரத்தம் தேங்குகிறதா?',

    // Immediate emergency instructions
    cprAlertTitle: 'உடனே 108-ல் CPR உதவி பெறுங்கள்',
    cprAlertBody: '108 அழைப்பை ஸ்பீக்கரில் வைத்து ஆபரேட்டர் வழிகாட்டலில் CPR செய்யுங்கள். அருகிலுள்ள அவசர மருத்துவமனைக்குச் செல்லுங்கள்.',
    bleedingAlertTitle: 'காயத்தின் மீது உறுதியாக அழுத்துங்கள்',
    bleedingAlertBody: 'சுத்தமான துணியை வைத்து கை எடுக்காமல் நேராக உறுதியாக அழுத்திப் பிடியுங்கள்.',

    // Result screen
    resultTitle: 'இந்த மருத்துவமனைக்குச் செல்லுங்கள்',
    resultSubCpr: 'அருகிலுள்ள அவசர மருத்துவமனை (108-ல் CPR உதவி பெறுங்கள்)',
    travelTimeOsrm: 'சாலைப் பயணம் {min} நிமிடம் (OSRM)',
    travelTimeStraight: '~{min} நிமிடம் கணிப்பு ({km} கி.மீ நேரடி தூரம் — வரைபட வழி கிடைக்கவில்லை)',
    reasonHeading: 'இந்த மருத்துவமனை ஏன்',
    navigateBtn: 'வழிகாட்டு (Navigate)',
    callHospitalBtn: 'மருத்துவமனையை அழை',
    smsHospitalBtn: 'SMS அனுப்பு',
    smsNotice: 'உங்கள் SMS செயலி இடம் மற்றும் அறிகுறிகளுடன் திறக்கும் (பெயர் அல்லது நோயறிதல் இல்லை).',
    doctorReviewNote: 'குறிப்பு: 20 நிமிட கூடுதல் பயண வரம்பு மாற்றக்கூடியது; மருத்துவர் சரிபார்ப்பு தேவை.',

    // Alert status on Driver screen
    alertSending: 'மருத்துவமனைக்குத் தகவல் அனுப்பப்படுகிறது...',
    alertWaiting: 'மருத்துவமனைக்குத் தகவல் அனுப்பப்பட்டது — பதிலுக்காகக் காத்திருக்கிறது ({sec}வி)',
    alertReady: 'மருத்துவமனை உறுதி: சிகிச்சைக்குத் தயாராக உள்ளது',
    alertCantTake: 'முந்தைய மருத்துவமனை ஏற்க முடியவில்லை. அடுத்த மருத்துவமனைக்கு மாற்றப்பட்டது:',
    alertTimeout: '30 வினாடிகளில் பதில் இல்லை — மருத்துவமனையை நேரடியாக அழைத்து விட்டுச் செல்லுங்கள்.',
    alertOffline: 'ஆஃப்லைன்: இணைய வழியில் அறிவிக்க முடியவில்லை. கீழே அழைக்கவும் அல்லது SMS அனுப்பவும்.',
    alertFailed: 'சேவையகத்தைத் தொடர்பு கொள்ள முடியவில்லை — நேரடியாக அழைக்கவும் அல்லது SMS அனுப்பவும்.',

    // Saved list view
    savedListTitle: 'சேமித்த மாதிரி மருத்துவமனைப் பட்டியல்',
    savedListDesc: 'ஆஃப்லைனிலும் வேலை செய்யும். இவை மாதிரி மருத்துவமனைகள் மட்டுமே — படுக்கை எண்ணிக்கை காட்டப்படாது.',
    capEmergency: 'அவசர சிகிச்சை',
    capCT: 'CT ஸ்கேன்',
    capNeuro: 'நரம்பியல் அறுவை',
    capSurgery: 'அறுவை சிகிச்சை',
    capBlood: 'இரத்த வங்கி',

    // Hospital screen (/hospital)
    hospHeader: 'மருத்துவமனை அவசர அறிவிப்புகள்',
    hospSub: 'உடனடி வரவேற்புத் திரை — நோயாளி பெயர் அல்லது நோயறிதல் சேமிக்கப்படாது',
    hospFilterAll: 'அனைத்து மருத்துவமனைகளும் (மாதிரி)',
    hospFilterLabel: 'திரை:',
    hospNoAlerts: 'தற்போது விபத்து அறிவிப்புகள் எதுவும் இல்லை.',
    hospNoAlertsHint: 'இந்தத் திரையைத் திறந்து வைத்திருங்கள். புதிய அறிவிப்புகள் தானாக இங்கே வரும்.',
    hospCondition: 'கவனிக்கப்பட்ட அறிகுறிகள்',
    hospLocation: 'ஓட்டுநர் இடம்',
    hospTime: 'அறிவிப்பு நேரம்',
    hospEta: 'பயண நேரம்',
    hospBtnReady: 'தயார் (Ready)',
    hospBtnCantTake: 'ஏற்க முடியாது',
    hospStatusWaiting: 'காத்திருக்கிறது ({sec}வி மீதம்)',
    hospStatusReady: 'தயார் என உறுதி செய்யப்பட்டது',
    hospStatusCantTake: 'ஏற்க முடியாது (அடுத்த மருத்துவமனைக்கு மாற்றப்பட்டது)',
    hospStatusTimeout: '30வி பதில் இல்லை — ஓட்டுநர் அழைத்துக்கொண்டு வரச் சொல்லப்பட்டது',

    // Condition phrases
    condNotBreathing: 'சாதாரணமாக மூச்சு விடவில்லை (CPR தேவை)',
    condNotAwake: 'விழித்திருக்கவில்லை',
    condBleeding: 'அதிக இரத்தப்போக்கு',
    condNoSerious: 'சாதாரண மூச்சு, விழிப்பு, அதிக இரத்தப்போக்கு இல்லை'
  }
};

export function formatStr(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : `{${k}}`));
}

export function buildConditionSummary(conditions, lang = 'en') {
  const t = TEXT[lang] || TEXT.en;
  const parts = [];
  if (conditions.notBreathing) parts.push(t.condNotBreathing);
  if (conditions.notAwake) parts.push(t.condNotAwake);
  if (conditions.heavyBleeding) parts.push(t.condBleeding);
  if (parts.length === 0) parts.push(t.condNoSerious);
  return parts.join(' • ');
}

export function buildSmsText({ conditions, locationLabel, travelMinutes, lang = 'en' }) {
  const summary = buildConditionSummary(conditions, lang);
  if (lang === 'ta') {
    return `FirstRide அவசர தகவல்: சாலை விபத்து நோயாளி வருகிறார். அறிகுறிகள்: ${summary}. இடம்: ${locationLabel}. பயண நேரம்: ~${travelMinutes} நிமிடம். (பெயர் இல்லை)`;
  }
  return `FirstRide Alert: Road crash patient arriving. Signs: ${summary}. Location: ${locationLabel}. ETA: ~${travelMinutes} min. (No name stored)`;
}

export function speakText(text, lang = 'en') {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang === 'ta' ? 'ta-IN' : 'en-IN';
    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    const match = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(lang === 'ta' ? 'ta' : 'en'));
    if (match) utter.voice = match;
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function isSpeechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
}
