-- Creator voice sample: a short recorded clip read from a scripted line.
--
-- Three things land together because they are one feature and splitting them
-- would leave a release where the section renders with nothing to read:
--
--   1. CreatorProfileLanguage."rank"  -- which language is the creator's primary
--   2. "VoiceScriptLine"             -- the scripts, 10 per language
--   3. "CreatorVoiceSample"          -- the recording itself, one per creator
--
-- ---------------------------------------------------------------------------
-- 1. Primary language
--
-- NOT NULL with a default rewrites no rows on PG 11+ (the default is stored in
-- the catalog, not written into every tuple), so this takes no table rewrite
-- and is safe while the API is serving.
--
-- Everyone starts at 0. That deliberately means "no primary chosen yet" rather
-- than "every language is primary": the voice section is the only place the
-- creator is asked to pick one, and until they do there is nothing truthful to
-- record. Readers must handle the no-choice-yet state.
ALTER TABLE "CreatorProfileLanguage" ADD COLUMN "rank" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "CreatorProfileLanguage_creatorProfileId_rank_idx" ON "CreatorProfileLanguage"("creatorProfileId", "rank");

-- ---------------------------------------------------------------------------
-- 2. The scripts
--
-- languageSlug is a loose reference to "CreatorFacetOption"."slug" where
-- dimension = 'LANGUAGE', NOT a foreign key. Re-seeding or pruning the facet
-- catalog is a routine operation in this codebase; a real FK would make it
-- cascade into the scripts, and a language briefly missing from the catalog
-- would take its scripts with it.
CREATE TABLE "VoiceScriptLine" (
    "id" UUID NOT NULL,
    "languageSlug" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoiceScriptLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VoiceScriptLine_languageSlug_lineNumber_key" ON "VoiceScriptLine"("languageSlug", "lineNumber");

CREATE INDEX "VoiceScriptLine_languageSlug_status_idx" ON "VoiceScriptLine"("languageSlug", "status");

-- ---------------------------------------------------------------------------
-- 3. The recording
--
-- creatorId is UNIQUE: one sample per creator. The creator picks a single
-- primary language and reads one line in it, so a second row would be an
-- ambiguity the UI has no way to present.
--
-- "scriptText" duplicates the line on purpose. These scripts will be corrected
-- by native speakers after launch, and an edit must not retroactively change
-- what an already-recorded clip claims to say. "scriptLineId" survives only to
-- answer "which line do creators pick?", and is SET NULL so deleting a retired
-- script never deletes a creator's recording.
CREATE TABLE "CreatorVoiceSample" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "languageSlug" TEXT NOT NULL,
    "scriptLineId" UUID,
    "scriptText" TEXT NOT NULL,
    "audioKey" TEXT NOT NULL,
    "audioUrl" TEXT,
    "durationMs" INTEGER,
    "sizeBytes" INTEGER,
    "contentType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreatorVoiceSample_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CreatorVoiceSample_creatorId_key" ON "CreatorVoiceSample"("creatorId");

CREATE INDEX "CreatorVoiceSample_scriptLineId_idx" ON "CreatorVoiceSample"("scriptLineId");

CREATE INDEX "CreatorVoiceSample_languageSlug_idx" ON "CreatorVoiceSample"("languageSlug");

ALTER TABLE "CreatorVoiceSample" ADD CONSTRAINT "CreatorVoiceSample_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CreatorVoiceSample" ADD CONSTRAINT "CreatorVoiceSample_scriptLineId_fkey" FOREIGN KEY ("scriptLineId") REFERENCES "VoiceScriptLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Seed: 200 lines across 20 languages.
--
-- Seeded here rather than in a seed script because deploy.sh runs
-- `prisma migrate deploy` and nothing else -- a script under prisma/ would
-- have to be remembered by hand on every environment, and the section is
-- empty without these rows.
--
-- ON CONFLICT DO NOTHING: the unique key is (languageSlug, lineNumber), so a
-- re-run is a no-op and any line corrected by a native speaker directly in the
-- database survives a replay of this migration.
--
-- "GoCollab" stays in Latin script in every language on purpose. Transliterating
-- a brand name is how creators end up mispronouncing it on camera.
--
-- The "other" language option gets no rows: it is the catalog's free-text
-- escape hatch, so there is no single language to write scripts in. The API
-- falls back to the english set for it.
INSERT INTO "VoiceScriptLine" ("id", "languageSlug", "lineNumber", "text", "status", "createdAt", "updatedAt") VALUES
  (gen_random_uuid(), 'english', 1, 'Hey, it''s me. Just recording this on my phone so you can hear how I actually sound. I''m on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 2, 'Hi! No script, nothing rehearsed — this is just me talking. Find me on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 3, 'Okay, one sec... yeah, that''s better. So this is my normal voice, every day. GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 4, 'Listen, the voice you''re hearing right now is the exact one you''ll get in the video. Promise. I''m on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 5, 'Hello! I talk a bit fast sometimes, so have a listen before you book me on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 6, 'Oh hey! It''s just a voice sample, nothing fancy. I''m on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 7, 'So... morning or night, my voice pretty much stays like this. GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 8, 'Hi! No edit, no filter, nothing added — just how it sounds. See you on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 9, 'Hey, can you hear me okay? Good. Your product would sound about like this. I''m on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 10, 'Right, let''s go — this is my voice, exactly as it is. I''m on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 1, 'हाँ तो... यही है मेरी नॉर्मल आवाज़। कुछ मिलाया नहीं। मैं GoCollab पर हूँ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 2, 'हाय! कोई स्क्रिप्ट नहीं, बस नॉर्मल बातचीत। मिलते हैं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 3, 'एक मिनट... हाँ, अब ठीक है। तो ये रही मेरी आवाज़, रोज़ जैसी होती है। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 4, 'सुनिए, अभी जो आवाज़ सुन रहे हैं, वीडियो में भी बिल्कुल वही मिलेगी। पक्का। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 5, 'हैलो! थोड़ा तेज़ बोलने की आदत है, तो पहले ही सुन लीजिए — फिर GoCollab पर बात।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 6, 'अरे हाय! बस आवाज़ का सैंपल है, कुछ खास नहीं। मैं GoCollab पर हूँ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 7, 'तो... सुबह हो या शाम, मेरी आवाज़ यही रहती है। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 8, 'नमस्ते! ना एडिट, ना फिल्टर, कुछ भी नहीं — जैसी है वैसी। मिलते हैं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 9, 'हाय, सुनाई दे रहा है? अच्छा। तो आपका प्रोडक्ट कुछ ऐसा ही सुनाई देगा। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 10, 'चलिए, शुरू करते हैं — ये है मेरी आवाज़, एकदम जैसी है वैसी। मैं GoCollab पर हूँ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 1, 'ఆ... సరే. ఇదే నా మామూలు గొంతు. ఏమీ కలపలేదు. నేను GoCollab లో ఉన్నాను.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 2, 'హాయ్! స్క్రిప్ట్ ఏమీ లేదు, ఊరికే మాట్లాడుతున్నాను. కలుద్దాం GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 3, 'ఒక్క నిమిషం... ఆ, ఇప్పుడు బాగుంది. ఇదే నా గొంతు, రోజూ ఇలాగే. GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 4, 'వినండి, ఇప్పుడు వింటున్న గొంతే వీడియోలో కూడా అచ్చం అలాగే వస్తుంది. ఖచ్చితంగా. GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 5, 'హలో! కొంచెం వేగంగా మాట్లాడే అలవాటు, అందుకే ముందే వినిపిస్తున్నాను. GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 6, 'అరే హాయ్! గొంతు శాంపిల్ అంతే, పెద్ద విషయం ఏమీ లేదు. నేను GoCollab లో ఉన్నాను.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 7, 'అయితే... పొద్దున్న అయినా, సాయంత్రం అయినా, నా గొంతు ఇలాగే ఉంటుంది. GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 8, 'నమస్కారం! ఎడిట్ లేదు, ఫిల్టర్ లేదు, ఏమీ లేదు — ఉన్నది ఉన్నట్టే. కలుద్దాం GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 9, 'హాయ్, వినిపిస్తోందా? సరే. మీ ప్రొడక్ట్ కూడా దాదాపు ఇలాగే వినిపిస్తుంది. GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 10, 'సరే, మొదలుపెడదాం — ఇదే నా గొంతు, ఏ మార్పూ లేకుండా. నేను GoCollab లో ఉన్నాను.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 1, 'हां, तर... हाच माझा नेहमीचा आवाज. काहीही मिसळलेलं नाही. मी GoCollab वर आहे.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 2, 'हाय! स्क्रिप्ट वगैरे काही नाही, नुसतं बोलणं चाललंय. भेटूया GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 3, 'एक मिनिट... हां, आता ठीक. हा माझा आवाज, रोज जसा असतो तसा. GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 4, 'ऐका, आत्ता जो आवाज ऐकताय, व्हिडिओतही अगदी तोच मिळेल. नक्की. GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 5, 'हॅलो! जरा भरभर बोलायची सवय आहे, म्हणून आधीच ऐकून घ्या — मग GoCollab वर बोलू.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 6, 'अरे हाय! फक्त आवाजाचा नमुना आहे, बाकी काही खास नाही. मी GoCollab वर आहे.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 7, 'तर... सकाळ असो की संध्याकाळ, माझा आवाज हाच राहतो. GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 8, 'नमस्कार! ना एडिट, ना फिल्टर, काहीच नाही — जसा आहे तसा. भेटूया GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 9, 'हाय, ऐकू येतंय ना? बरं. मग तुमचं प्रॉडक्टही साधारण असंच ऐकू येईल. GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 10, 'चला, सुरुवात करूया — हा माझा आवाज, जसाच्या तसा. मी GoCollab वर आहे.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 1, 'ಹಾಂ, ಸರಿ... ಇದೇ ನನ್ನ ಮಾಮೂಲಿ ಧ್ವನಿ. ಏನೂ ಸೇರಿಸಿಲ್ಲ. ನಾನು GoCollab ನಲ್ಲಿದ್ದೇನೆ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 2, 'ಹಾಯ್! ಸ್ಕ್ರಿಪ್ಟ್ ಏನೂ ಇಲ್ಲ, ಸುಮ್ಮನೆ ಮಾತು. ಸಿಗೋಣ GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 3, 'ಒಂದು ನಿಮಿಷ... ಹಾಂ, ಈಗ ಸರಿಯಾಯ್ತು. ಇದೇ ನನ್ನ ಧ್ವನಿ, ದಿನಾ ಹೀಗೇ. GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 4, 'ಕೇಳಿ, ಈಗ ಕೇಳ್ತಾ ಇರೋ ಧ್ವನಿನೇ ವಿಡಿಯೋದಲ್ಲೂ ಅಷ್ಟೇ ಸಿಗುತ್ತೆ. ಗ್ಯಾರಂಟಿ. GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 5, 'ಹಲೋ! ಸ್ವಲ್ಪ ಬೇಗ ಮಾತಾಡೋ ಅಭ್ಯಾಸ, ಅದಕ್ಕೆ ಮೊದಲೇ ಕೇಳಿಸ್ತಿದ್ದೀನಿ. GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 6, 'ಏ ಹಾಯ್! ಧ್ವನಿ ಸ್ಯಾಂಪಲ್ ಅಷ್ಟೇ, ದೊಡ್ಡ ವಿಷಯ ಏನಿಲ್ಲ. ನಾನು GoCollab ನಲ್ಲಿದ್ದೇನೆ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 7, 'ಹಾಗಾದ್ರೆ... ಬೆಳಗ್ಗೆ ಆಗಲಿ, ಸಂಜೆ ಆಗಲಿ, ನನ್ನ ಧ್ವನಿ ಹೀಗೇ ಇರುತ್ತೆ. GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 8, 'ನಮಸ್ಕಾರ! ಎಡಿಟ್ ಇಲ್ಲ, ಫಿಲ್ಟರ್ ಇಲ್ಲ, ಏನೂ ಇಲ್ಲ — ಇರೋ ಹಾಗೇ. ಸಿಗೋಣ GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 9, 'ಹಾಯ್, ಕೇಳಿಸ್ತಿದೆಯಾ? ಸರಿ. ಹಾಗಾದ್ರೆ ನಿಮ್ಮ ಪ್ರೊಡಕ್ಟೂ ಹೀಗೇ ಕೇಳಿಸುತ್ತೆ. GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 10, 'ಸರಿ, ಶುರು ಮಾಡೋಣ — ಇದೇ ನನ್ನ ಧ್ವನಿ, ಇದ್ದ ಹಾಗೇ. ನಾನು GoCollab ನಲ್ಲಿದ್ದೇನೆ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 1, 'হ্যাঁ, তো... এটাই আমার স্বাভাবিক গলা। কিছু মেশানো নেই। আমি GoCollab-এ আছি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 2, 'হাই! কোনো স্ক্রিপ্ট নেই, এমনিই বলছি। দেখা হবে GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 3, 'এক মিনিট... হ্যাঁ, এবার ঠিক আছে। এই আমার গলা, রোজ যেমন থাকে। GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 4, 'শুনুন, এখন যে গলা শুনছেন, ভিডিওতেও হুবহু সেটাই পাবেন। কথা দিলাম। GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 5, 'হ্যালো! একটু তাড়াতাড়ি বলার অভ্যাস, তাই আগেই শুনিয়ে নিচ্ছি। GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 6, 'আরে হাই! শুধু গলার স্যাম্পল, বিশেষ কিছু না। আমি GoCollab-এ আছি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 7, 'তাহলে... সকাল হোক বা সন্ধে, আমার গলা এরকমই থাকে। GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 8, 'নমস্কার! এডিট নেই, ফিল্টার নেই, কিছুই নেই — যেমন আছে তেমন। দেখা হবে GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 9, 'হাই, শুনতে পাচ্ছেন? আচ্ছা। তাহলে আপনার প্রোডাক্টও মোটামুটি এরকমই শোনাবে। GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 10, 'ঠিক আছে, শুরু করা যাক — এই আমার গলা, একদম যেমন আছে। আমি GoCollab-এ আছি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 1, 'ஆமா, சரி... இதுதான் என்னோட நார்மல் வாய்ஸ். எதுவும் சேர்க்கல. நான் GoCollab-ல இருக்கேன்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 2, 'ஹாய்! ஸ்கிரிப்ட் எதுவும் இல்ல, சும்மா பேசிட்டு இருக்கேன். GoCollab-ல பார்ப்போம்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 3, 'ஒரு நிமிஷம்... ஆமா, இப்போ சரியா இருக்கு. இதுதான் என் குரல், தினமும் இப்படித்தான். GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 4, 'கேளுங்க, இப்போ கேட்குற குரல்தான் வீடியோலயும் அப்படியே வரும். நிச்சயமா. GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 5, 'ஹலோ! கொஞ்சம் வேகமா பேசுற பழக்கம், அதான் முன்னாடியே கேட்டுக்குங்க. GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 6, 'ஏய் ஹாய்! வாய்ஸ் சாம்பிள் அவ்ளோதான், பெரிசா ஒண்ணும் இல்ல. நான் GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 7, 'அப்போ... காலையா இருந்தாலும் சாயங்காலமா இருந்தாலும், என் குரல் இப்படித்தான். GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 8, 'வணக்கம்! எடிட் இல்ல, ஃபில்டர் இல்ல, ஒண்ணுமே இல்ல — இருக்குறது இருக்குறபடி. GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 9, 'ஹாய், கேட்குதா? சரி. அப்போ உங்க ப்ராடக்ட்டும் இப்படித்தான் கேட்கும். GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 10, 'சரி, ஆரம்பிக்கலாம் — இதுதான் என் குரல், அப்படியே. நான் GoCollab-ல இருக்கேன்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 1, 'ਹਾਂ ਜੀ... ਇਹੀ ਮੇਰੀ ਆਮ ਆਵਾਜ਼ ਹੈ। ਕੁਝ ਮਿਲਾਇਆ ਨਹੀਂ। ਮੈਂ GoCollab ''ਤੇ ਹਾਂ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 2, 'ਹਾਇ! ਕੋਈ ਸਕ੍ਰਿਪਟ ਨਹੀਂ, ਬੱਸ ਐਵੇਂ ਗੱਲਬਾਤ। ਮਿਲਦੇ ਹਾਂ GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 3, 'ਇੱਕ ਮਿੰਟ... ਹਾਂ, ਹੁਣ ਠੀਕ ਹੈ। ਇਹ ਮੇਰੀ ਆਵਾਜ਼, ਰੋਜ਼ ਜਿਹੋ ਜਿਹੀ ਹੁੰਦੀ ਹੈ। GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 4, 'ਸੁਣੋ, ਜਿਹੜੀ ਆਵਾਜ਼ ਹੁਣ ਸੁਣ ਰਹੇ ਹੋ, ਵੀਡੀਓ ਵਿੱਚ ਵੀ ਬਿਲਕੁਲ ਉਹੀ ਮਿਲੇਗੀ। ਪੱਕਾ। GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 5, 'ਹੈਲੋ! ਥੋੜ੍ਹਾ ਤੇਜ਼ ਬੋਲਣ ਦੀ ਆਦਤ ਹੈ, ਇਸ ਲਈ ਪਹਿਲਾਂ ਹੀ ਸੁਣ ਲਵੋ। GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 6, 'ਓਏ ਹਾਇ! ਬੱਸ ਆਵਾਜ਼ ਦਾ ਨਮੂਨਾ ਹੈ, ਹੋਰ ਕੁਝ ਖਾਸ ਨਹੀਂ। ਮੈਂ GoCollab ''ਤੇ ਹਾਂ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 7, 'ਤਾਂ... ਸਵੇਰ ਹੋਵੇ ਜਾਂ ਸ਼ਾਮ, ਮੇਰੀ ਆਵਾਜ਼ ਇਹੀ ਰਹਿੰਦੀ ਹੈ। GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 8, 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਨਾ ਐਡਿਟ, ਨਾ ਫਿਲਟਰ, ਕੁਝ ਵੀ ਨਹੀਂ — ਜਿਵੇਂ ਹੈ ਉਵੇਂ। ਮਿਲਦੇ ਹਾਂ GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 9, 'ਹਾਇ, ਸੁਣ ਰਹੇ ਹੋ? ਚੰਗਾ। ਫਿਰ ਤੁਹਾਡਾ ਪ੍ਰੋਡਕਟ ਵੀ ਕੁਝ ਇਸੇ ਤਰ੍ਹਾਂ ਸੁਣਾਈ ਦੇਵੇਗਾ। GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 10, 'ਚਲੋ, ਸ਼ੁਰੂ ਕਰੀਏ — ਇਹ ਮੇਰੀ ਆਵਾਜ਼, ਜਿਵੇਂ ਦੀ ਹੈ ਉਵੇਂ ਦੀ। ਮੈਂ GoCollab ''ਤੇ ਹਾਂ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 1, 'അതെ, ശരി... ഇതാണ് എന്റെ സാധാരണ ശബ്ദം. ഒന്നും ചേർത്തിട്ടില്ല. ഞാൻ GoCollab-ൽ ഉണ്ട്.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 2, 'ഹായ്! സ്ക്രിപ്റ്റ് ഒന്നുമില്ല, വെറുതെ സംസാരിക്കുകയാണ്. കാണാം GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 3, 'ഒരു നിമിഷം... അതെ, ഇപ്പോൾ ശരിയായി. ഇതാണ് എന്റെ ശബ്ദം, ദിവസവും ഇങ്ങനെ തന്നെ. GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 4, 'കേൾക്കൂ, ഇപ്പോൾ കേൾക്കുന്ന ശബ്ദം തന്നെയാണ് വീഡിയോയിലും കിട്ടുക. ഉറപ്പാണ്. GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 5, 'ഹലോ! അൽപ്പം വേഗത്തിൽ സംസാരിക്കുന്ന ശീലമുണ്ട്, അതുകൊണ്ട് മുൻകൂട്ടി കേട്ടോളൂ. GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 6, 'ഹേയ് ഹായ്! വെറും ശബ്ദത്തിന്റെ സാമ്പിൾ, അത്രേയുള്ളൂ. ഞാൻ GoCollab-ൽ ഉണ്ട്.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 7, 'അപ്പോൾ... രാവിലെ ആയാലും വൈകുന്നേരം ആയാലും എന്റെ ശബ്ദം ഇങ്ങനെ തന്നെ. GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 8, 'നമസ്കാരം! എഡിറ്റില്ല, ഫിൽട്ടറില്ല, ഒന്നുമില്ല — ഉള്ളത് ഉള്ളതുപോലെ. കാണാം GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 9, 'ഹായ്, കേൾക്കുന്നുണ്ടോ? ശരി. എങ്കിൽ നിങ്ങളുടെ പ്രൊഡക്ടും ഏകദേശം ഇങ്ങനെ കേൾക്കും. GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 10, 'ശരി, തുടങ്ങാം — ഇതാണ് എന്റെ ശബ്ദം, അതേപടി. ഞാൻ GoCollab-ൽ ഉണ്ട്.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 1, 'હા, તો... આ જ મારો સામાન્ય અવાજ છે. કંઈ ભેળવ્યું નથી. હું GoCollab પર છું.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 2, 'હાય! કોઈ સ્ક્રિપ્ટ નથી, બસ એમ જ વાત. મળીએ GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 3, 'એક મિનિટ... હા, હવે બરાબર. આ મારો અવાજ, રોજ જેવો હોય છે તેવો. GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 4, 'સાંભળો, અત્યારે જે અવાજ સાંભળો છો, વીડિયોમાં પણ બિલકુલ એ જ મળશે. પાક્કું. GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 5, 'હેલો! થોડું ઝડપથી બોલવાની ટેવ છે, એટલે પહેલેથી સાંભળી લો. GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 6, 'અરે હાય! બસ અવાજનો નમૂનો છે, બીજું કંઈ ખાસ નહીં. હું GoCollab પર છું.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 7, 'તો... સવાર હોય કે સાંજ, મારો અવાજ આવો જ રહે છે. GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 8, 'નમસ્તે! ના એડિટ, ના ફિલ્ટર, કશું જ નહીં — જેવો છે તેવો. મળીએ GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 9, 'હાય, સંભળાય છે? સારું. તો તમારું પ્રોડક્ટ પણ લગભગ આવું જ સંભળાશે. GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 10, 'ચાલો, શરૂ કરીએ — આ મારો અવાજ, જેવો છે તેવો. હું GoCollab પર છું.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 1, 'ہاں تو... یہی میری عام آواز ہے۔ کچھ ملایا نہیں۔ میں GoCollab پر ہوں۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 2, 'ہائے! کوئی اسکرپٹ نہیں، بس ایسے ہی بات چیت۔ ملتے ہیں GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 3, 'ایک منٹ... ہاں، اب ٹھیک ہے۔ یہ میری آواز، روز جیسی ہوتی ہے۔ GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 4, 'سنیے، ابھی جو آواز سن رہے ہیں، ویڈیو میں بھی بالکل وہی ملے گی۔ پکا۔ GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 5, 'ہیلو! تھوڑا تیز بولنے کی عادت ہے، اس لیے پہلے ہی سن لیجیے۔ GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 6, 'ارے ہائے! بس آواز کا نمونہ ہے، اور کچھ خاص نہیں۔ میں GoCollab پر ہوں۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 7, 'تو... صبح ہو یا شام، میری آواز یہی رہتی ہے۔ GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 8, 'آداب! نہ ایڈٹ، نہ فلٹر، کچھ بھی نہیں — جیسی ہے ویسی۔ ملتے ہیں GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 9, 'ہائے، سنائی دے رہا ہے؟ اچھا۔ تو آپ کا پروڈکٹ بھی کچھ ایسا ہی سنائی دے گا۔ GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 10, 'چلیے، شروع کرتے ہیں — یہ میری آواز، جیسی ہے ویسی۔ میں GoCollab پر ہوں۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 1, 'ହଁ, ତାହେଲେ... ଏଇଟା ହିଁ ମୋର ସାଧାରଣ ସ୍ୱର। କିଛି ମିଶାଇ ନାହିଁ। ମୁଁ GoCollab ରେ ଅଛି।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 2, 'ହାଏ! କୌଣସି ସ୍କ୍ରିପ୍ଟ ନାହିଁ, ଏମିତି ହିଁ କହୁଛି। ଦେଖା ହେବ GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 3, 'ଏକ ମିନିଟ... ହଁ, ଏବେ ଠିକ ଅଛି। ଏଇଟା ମୋ ସ୍ୱର, ପ୍ରତିଦିନ ଯେମିତି ଥାଏ। GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 4, 'ଶୁଣନ୍ତୁ, ଏବେ ଯେଉଁ ସ୍ୱର ଶୁଣୁଛନ୍ତି, ଭିଡିଓରେ ବି ଠିକ୍ ସେଇଆ ମିଳିବ। ନିଶ୍ଚିତ। GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 5, 'ହେଲୋ! ଟିକେ ଶୀଘ୍ର କହିବାର ଅଭ୍ୟାସ, ତେଣୁ ଆଗରୁ ଶୁଣି ନିଅନ୍ତୁ। GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 6, 'ଆରେ ହାଏ! କେବଳ ସ୍ୱରର ନମୁନା, ଆଉ କିଛି ବିଶେଷ ନୁହେଁ। ମୁଁ GoCollab ରେ ଅଛି।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 7, 'ତାହେଲେ... ସକାଳ ହେଉ କି ସନ୍ଧ୍ୟା, ମୋ ସ୍ୱର ଏମିତି ହିଁ ରହେ। GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 8, 'ନମସ୍କାର! ଏଡିଟ ନାହିଁ, ଫିଲ୍ଟର ନାହିଁ, କିଛି ନାହିଁ — ଯେମିତି ଅଛି ସେମିତି। ଦେଖା ହେବ GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 9, 'ହାଏ, ଶୁଣାଯାଉଛି? ଭଲ। ତେବେ ଆପଣଙ୍କ ପ୍ରଡକ୍ଟ ବି ପ୍ରାୟ ଏମିତି ଶୁଣାଯିବ। GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 10, 'ଠିକ ଅଛି, ଆରମ୍ଭ କରିବା — ଏଇଟା ମୋ ସ୍ୱର, ଯେମିତି ଅଛି ସେମିତି। ମୁଁ GoCollab ରେ ଅଛି।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 1, 'হয়, তেনেহলে... এইটোৱেই মোৰ সাধাৰণ মাত। একো মিহলোৱা নাই। মই GoCollab-ত আছোঁ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 2, 'হাই! কোনো স্ক্ৰিপ্ট নাই, এনেয়ে কৈ আছোঁ। লগ পাম GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 3, 'এক মিনিট... হয়, এতিয়া ঠিক আছে। এইটো মোৰ মাত, প্ৰতিদিনে যেনেকুৱা থাকে। GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 4, 'শুনক, এতিয়া যি মাত শুনি আছে, ভিডিঅ''তো ঠিক সেইটোৱেই পাব। নিশ্চিত। GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 5, 'হেলো! অলপ সোনকালে কোৱাৰ অভ্যাস, সেয়েহে আগতেই শুনি লওক। GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 6, 'আৰে হাই! কেৱল মাতৰ নমুনা, আন একো বিশেষ নহয়। মই GoCollab-ত আছোঁ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 7, 'তেনেহলে... ৰাতিপুৱা হওক বা আবেলি, মোৰ মাত এনেকুৱাই থাকে। GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 8, 'নমস্কাৰ! এডিট নাই, ফিল্টাৰ নাই, একো নাই — যেনেকুৱা আছে তেনেকুৱাই। লগ পাম GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 9, 'হাই, শুনা পাইছে নেকি? ভাল। তেন্তে আপোনাৰ প্ৰডাক্টো প্ৰায় এনেকুৱাই শুনা পাব। GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 10, 'ঠিক আছে, আৰম্ভ কৰোঁ — এইটো মোৰ মাত, যেনেকুৱা আছে তেনেকুৱাই। মই GoCollab-ত আছোঁ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 1, 'हो, त... यही हो मेरो सामान्य स्वर। केही मिसाएको छैन। म GoCollab मा छु।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 2, 'ह्याइ! कुनै स्क्रिप्ट छैन, यसै कुरा गर्दै। भेटौंला GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 3, 'एक मिनेट... हो, अब ठीक छ। यो मेरो स्वर, हरेक दिन जस्तो हुन्छ। GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 4, 'सुन्नुहोस्, अहिले जुन स्वर सुन्दै हुनुहुन्छ, भिडियोमा पनि ठ्याक्कै त्यही पाउनुहुन्छ। पक्का। GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 5, 'हेलो! अलि छिटो बोल्ने बानी छ, त्यसैले पहिले नै सुनिहाल्नुहोस्। GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 6, 'ए ह्याइ! स्वरको नमुना मात्रै, अरू केही खास छैन। म GoCollab मा छु।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 7, 'त... बिहान होस् या बेलुका, मेरो स्वर यस्तै रहन्छ। GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 8, 'नमस्ते! न एडिट, न फिल्टर, केही पनि छैन — जस्तो छ उस्तै। भेटौंला GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 9, 'ह्याइ, सुनिँदै छ? हुन्छ। त्यसो भए तपाईंको प्रोडक्ट पनि लगभग यस्तै सुनिन्छ। GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 10, 'ठीक छ, सुरु गरौं — यो मेरो स्वर, जस्तो छ उस्तै। म GoCollab मा छु।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 1, 'हंय, तर... होच म्हजो सादो आवाज. कांय मिसळूंक ना. हांव GoCollab चेर आसां.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 2, 'हाय! खंयचीच स्क्रिप्ट ना, फकत अशेंच उलोवप. मेळूंया GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 3, 'एक मिनीट... हंय, आतां बरें. हो म्हजो आवाज, दर दिसा जसो आसता तसो. GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 4, 'आयकात, आतां जो आवाज आयकतात, व्हिडिओंतय नेमको तोच मेळटलो. खात्री. GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 5, 'हॅलो! थोडें बेगीन उलोवपाची सवय आसा, देखून आदींच आयकून घेयात. GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 6, 'अरे हाय! फकत आवाजाचो नमुनो, हेर कांय खास ना. हांव GoCollab चेर आसां.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 7, 'तर... सकाळ आसूं वा सांज, म्हजो आवाज असोच उरता. GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 8, 'नमस्कार! ना एडीट, ना फिल्टर, कांयच ना — जसो आसा तसो. मेळूंया GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 9, 'हाय, आयकता? बरें. तर तुमचें प्रॉडक्टय सुमार अशेंच आयकतलें. GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 10, 'बरें, सुरवात करूंया — हो म्हजो आवाज, जसो आसा तसो. हांव GoCollab चेर आसां.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 1, 'हँ, त... इएह हमर सामान्य स्वर अछि। किछु मिलाओल नहि। हम GoCollab पर छी।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 2, 'हाय! कोनो स्क्रिप्ट नहि, बस एहिना गप्प-सप्प। भेट हएत GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 3, 'एक मिनट... हँ, आब ठीक अछि। ई हमर स्वर, रोज जेहन रहैत अछि। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 4, 'सुनू, एखन जे स्वर सुनि रहल छी, वीडियोमे सेहो ठीक वएह भेटत। पक्का। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 5, 'हेलो! जरा तेज बाजब क'' आदति अछि, तेँ पहिनहि सुनि लिअ''। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 6, 'आरे हाय! बस स्वरक नमूना थिक, आर किछु खास नहि। हम GoCollab पर छी।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 7, 'त... भोर होअय वा साँझ, हमर स्वर एहने रहैत अछि। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 8, 'प्रणाम! नहि एडिट, नहि फिल्टर, किछु नहि — जेहन अछि तेहन। भेट हएत GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 9, 'हाय, सुनाइ पड़ि रहल अछि? नीक। तखन अहाँक प्रोडक्ट सेहो करीब एहने सुनाएत। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 10, 'ठीक अछि, शुरू करी — ई हमर स्वर, जेहन अछि तेहन। हम GoCollab पर छी।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 1, 'हां जी... एह्यै मेरी आम आवाज़ ऐ। कुछ रलाया नेईं। मैं GoCollab पर आं।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 2, 'हाय! कोई स्क्रिप्ट नेईं, बस ऐवें गल्लबात। मिलने आं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 3, 'इक मिनट... हां, हुन ठीक ऐ। एह् मेरी आवाज़, रोज़ जिस चाल्ली दी होंदी ऐ। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 4, 'सुनो, हुन जेह्ड़ी आवाज़ सुनै करदे ओ, वीडियो च बी बिल्कुल ओह्यै मिलनी ऐ। पक्का। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 5, 'हैलो! थोह्ड़ा तेज़ बोलने दी आदत ऐ, इस आस्तै पैह्लें गै सुनी लैओ। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 6, 'ओए हाय! बस आवाज़ दा नमूना ऐ, होर कुछ खास नेईं। मैं GoCollab पर आं।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 7, 'तां... सवेर होवै जां सैंझ, मेरी आवाज़ एह्यै रौंह्दी ऐ। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 8, 'नमस्कार! ना एडिट, ना फिल्टर, कुछ बी नेईं — जिस चाल्ली दी ऐ ओस चाल्ली दी। मिलने आं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 9, 'हाय, सुनै करदे ओ? अच्छा। तां तुंदा प्रोडक्ट बी कुछ इयै चाल्ली सुनोग। GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 10, 'चलो, शुरू करने आं — एह् मेरी आवाज़, जिस चाल्ली दी ऐ ओस चाल्ली दी। मैं GoCollab पर आं।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 1, 'आम्, अस्तु... एषः एव मम सामान्यः स्वरः। किमपि न मिश्रितम्। अहं GoCollab इत्यत्र अस्मि।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 2, 'नमस्ते! लेखः कोऽपि नास्ति, एवमेव सम्भाषणम्। मिलामः GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 3, 'क्षणम्... आम्, अधुना सम्यक्। एषः मम स्वरः, प्रतिदिनं यथा भवति। GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 4, 'शृणुत, अधुना यं स्वरं शृण्वन्ति, चलचित्रे अपि सः एव श्रोष्यते। निश्चितम्। GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 5, 'नमस्कारः! किञ्चित् शीघ्रं वक्तुं स्वभावः, अतः प्राक् एव शृणुत। GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 6, 'अहो! केवलं स्वरस्य निदर्शनम्, अन्यत् किमपि न। अहं GoCollab इत्यत्र अस्मि।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 7, 'तर्हि... प्रातः वा सायं वा, मम स्वरः एवमेव तिष्ठति। GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 8, 'नमस्ते! न संस्करणम्, न परिष्कारः, किमपि न — यथा अस्ति तथैव। मिलामः GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 9, 'आम्, श्रूयते किम्? साधु। तर्हि भवतः वस्तु अपि प्रायः एवमेव श्रोष्यते। GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 10, 'अस्तु, आरभामहे — एषः मम स्वरः, यथावत्। अहं GoCollab इत्यत्र अस्मि।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 1, 'হোয়, অদুগা... মসি ঐগী মসাগী খোন্থোক্নি। করিসু য়ান্সিন্দে। ঐ GoCollab দা লৈ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 2, 'হায়! স্ক্রিপ্ত অমত্তা লৈতে, অসুম্না ৱা ঙাংবনি। উনসি GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 3, 'মিনিট অমা... হোয়, হৌজিক ফজরে। মসি ঐগী খোন্থোক, নুমিৎ খুদিংগী অসুম্না। GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 4, 'তাবিয়ু, হৌজিক তারিবা খোন্থোক অসিমক ভিদিঅদসু ফংগনি। শোয়দনা। GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 5, 'হেল্লো! খরা য়াংনা ৱা ঙাংবগী মওং লৈ, মরম অদুনা হানবদগী তাবিয়ু। GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 6, 'অদো হায়! খোন্থোকী খুদম খক্তনি, অতোপ্পা করিসু নত্তে। ঐ GoCollab দা লৈ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 7, 'অদুগা... অয়ুক ওইরবসু নুমিদাং ওইরবসু, ঐগী খোন্থোক অসুম্না লৈ। GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 8, 'খুরুমজরি! এদিত লৈতে, ফিল্তর লৈতে, করিসু লৈতে — লৈবা অদুগুম্না। উনসি GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 9, 'হায়, তারিব্রা? ফরে। অদুগা নখোয়গী প্রোদক্তসু অসুম্না তারগনি। GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 10, 'ফরে, হৌরসি — মসি ঐগী খোন্থোক্নি, লৈবা অদুগুম্না। ঐ GoCollab দা লৈ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 1, 'ها، ته... اها ئي منهنجي عام آواز آهي. ڪجهه ملايو ناهي. مان GoCollab تي آهيان.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 2, 'هاءِ! ڪا اسڪرپٽ ناهي، بس ائين ئي ڳالهه ٻولهه. ملنداسين GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 3, 'هڪ منٽ... ها، هاڻي ٺيڪ آهي. هيءَ منهنجي آواز، روز جهڙي هوندي آهي. GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 4, 'ٻڌو، هن وقت جيڪا آواز ٻڌي رهيا آهيو، وڊيو ۾ به بلڪل اها ئي ملندي. پڪ. GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 5, 'هيلو! ٿورو تکو ڳالهائڻ جي عادت آهي، ان ڪري اڳواٽ ٻڌي ڇڏيو. GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 6, 'اڙي هاءِ! بس آواز جو نمونو آهي، ٻيو ڪجهه خاص ناهي. مان GoCollab تي آهيان.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 7, 'ته... صبح هجي يا شام، منهنجي آواز اهائي رهندي آهي. GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 8, 'آداب! نه ايڊٽ، نه فلٽر، ڪجهه به نه — جيئن آهي تيئن. ملنداسين GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 9, 'هاءِ، ٻڌڻ ۾ اچي ٿو؟ چڱو. ته اوهان جو پراڊڪٽ به لڳ ڀڳ ائين ئي ٻڌبو. GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 10, 'ٺيڪ آهي، شروع ڪريون — هيءَ منهنجي آواز، جيئن آهي تيئن. مان GoCollab تي آهيان.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("languageSlug", "lineNumber") DO NOTHING;
