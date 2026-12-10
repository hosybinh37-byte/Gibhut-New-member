import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const port = Number(process.env.PORT || 3000);
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
app.use(express.json({ limit: '2mb' }));

function getGemini(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('Chưa cấu hình GEMINI_API_KEY trong Secrets/biến môi trường của server.');
  return new GoogleGenAI({ apiKey });
}

function parseJson(text: string): any {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Gemini không trả JSON hợp lệ. Hãy thử lại.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function generateJson(prompt: string): Promise<any> {
  const result = await getGemini().models.generateContent({
    model: modelName,
    contents: prompt,
    config: { responseMimeType: 'application/json', temperature: 0.7 },
  });
  if (!result.text) throw new Error('Gemini trả về phản hồi rỗng. Kiểm tra model, quota hoặc API key.');
  return parseJson(result.text);
}

function errorResponse(res: Response, error: unknown) {
  const message = error instanceof Error ? error.message : 'Lỗi không xác định khi gọi Gemini.';
  res.status(/GEMINI_API_KEY|API key/i.test(message) ? 503 : 500).json({ error: message });
}

function bibleSummary(bible: any = {}) {
  return {
    project: bible.identity || {},
    characters: (bible.characters || []).map((c: any) => ({
      id: c.id, name: c.name, age: c.age, role: c.roleLabel, face: c.face,
      hair: c.hairStyle, wardrobe: c.defaultWardrobe, personality: c.personality,
      visualIdentity: c.englishVisualIdentity,
    })),
    locations: (bible.locations || []).map((l: any) => ({
      id: l.id, name: l.name, architecture: l.architecture,
      layout: l.spatialLayout, visualAnchor: l.englishEnvironmentAnchor,
    })),
    props: (bible.props || []).map((p: any) => ({ id: p.id, name: p.name, details: p.shape, state: p.episodeState })),
  };
}

app.get('/api/studio/health', (_req, res) => {
  res.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    model: modelName,
    engineAdapter: {
      primaryEngine: 'GOOGLE_FLOW_VEO', secondaryEngine: 'MUSE_FUTURE_ADAPTER',
      googleFlowMode: 'MANUAL_GUIDED_WORKSPACE', museStatus: 'NOT_YET_CONFIGURED',
      configured: false, veoConfigured: false,
    },
  });
});

app.post('/api/studio/analyze-idea', async (req, res) => {
  try {
    const { idea, targetPlatform, pillar, bible, series } = req.body || {};
    if (typeof idea !== 'string' || !idea.trim()) return res.status(400).json({ error: 'Nhập ý tưởng trước khi phân tích.' });
    const result = await generateJson(`Bạn là AI Showrunner dự án MNV-001, Mái Nhà Việt. Phân tích ý tưởng và chỉ trả JSON:
{"detectedPillar":"PILLAR_01_FAMILY_LOVE","logline":"","emotionalMessage":"","seriesFit":"","suggestedCharacters":["CHAR-001"],"suggestedLocations":["LOC-001"],"recommendedFormat":"${targetPlatform || 'YOUTUBE_16_9'}","recommendedGenerationMode":"REFERENCE_BASED","coreHook":"","clarifyingQuestions":[],"evaluation":{"emotionalImpact":8,"relatability":8,"storyOriginality":8,"culturalAuthenticity":9,"characterDevelopment":8,"visualPotential":8,"audienceRetention":8,"productionFeasibility":8,"productionDifficulty":"Trung bình","bibleCompatibility":"Tương thích hoàn toàn","approvedForProduction":true}}
Điểm 1-10. Chỉ chọn ID có trong Bible; không sửa canon. Ý tưởng: ${idea.trim()}
Pillar: ${pillar || ''}; platform: ${targetPlatform || 'YOUTUBE_16_9'}
Series: ${JSON.stringify(series || {})}
Bible: ${JSON.stringify(bibleSummary(bible))}`);
    res.json({
      detectedPillar: result.detectedPillar || pillar || 'PILLAR_01_FAMILY_LOVE',
      logline: result.logline || '', emotionalMessage: result.emotionalMessage || '',
      seriesFit: result.seriesFit || '', suggestedCharacters: result.suggestedCharacters || [],
      suggestedLocations: result.suggestedLocations || [], recommendedFormat: result.recommendedFormat || targetPlatform,
      recommendedGenerationMode: result.recommendedGenerationMode || 'REFERENCE_BASED',
      coreHook: result.coreHook || '', clarifyingQuestions: result.clarifyingQuestions || [],
      evaluation: result.evaluation || {},
      bibleValidation: { valid: true, checkedAt: new Date().toISOString().slice(0, 10), conflicts: [], summary: 'Gemini được hướng dẫn chỉ dùng Bible gửi kèm; cần người dùng rà soát trước khi duyệt.' },
    });
  } catch (error) { errorResponse(res, error); }
});

app.post('/api/studio/generate-episode', async (req, res) => {
  try {
    const { idea, targetPlatform = 'YOUTUBE_16_9', pillar = 'PILLAR_01_FAMILY_LOVE', engine = 'GOOGLE_FLOW_VEO', bible, series, nextEpisodeNumber = 1 } = req.body || {};
    if (typeof idea !== 'string' || !idea.trim()) return res.status(400).json({ error: 'Nhập ý tưởng tập phim.' });
    const bibleData = bibleSummary(bible);
    const draft = await generateJson(`Bạn là biên kịch/đạo diễn của Mái Nhà Việt MNV-001. Tạo production draft 3 phút nguyên bản; không tuyên bố đã render video. Trả duy nhất JSON theo cấu trúc:
{"concept":{"episodeTitle":"","logline":"","emotionalMessage":"","conflict":"","desiredOutcome":"","synopsis":"","characterIds":[],"locationIds":[],"propIds":[]},"acts":[{"actNumber":1,"actName":"HOOK & SETUP","timeRange":"00:00–00:30","summary":"","emotionalBeat":""},{"actNumber":2,"actName":"DEVELOPMENT","timeRange":"00:30–02:15","summary":"","emotionalBeat":""},{"actNumber":3,"actName":"RESOLUTION","timeRange":"02:15–03:00","summary":"","emotionalBeat":""}],"fullScript":[{"sceneId":"SC001","timeRange":"","space":"","timeCode":"TIME-04","timeOfDay":"","action":"","expression":"","dialogue":"","speakerId":"CHAR-001","soundCue":""}],"scenes":[{"id":"SC001","act":"ACT 1","durationSec":30,"purpose":"","characterIds":[],"locationId":"LOC-001","timeCode":"TIME-04","action":"","emotion":"","cameraAngle":"","lighting":"","audioCue":"","prevLink":"","nextLink":""}],"shots":[{"sceneId":"SC001","durationSec":7,"characterIds":[],"locationId":"LOC-001","propIds":[],"timeCode":"TIME-04","actionSummary":"","facialExpression":"","dialogueLine":"","voiceOverLine":"","speakerId":"CHAR-001","backgroundSound":"","soundEffects":"","musicCue":"","transition":"Hard Cut","continuityNotes":"","veoPrompt":{"sceneGoal":"","characterIdentity":"","characterAppearance":"","wardrobeInstruction":"","referenceAssetsInstruction":"","environment":"","timeAndLighting":"","cameraFraming":"","cameraMovement":"","characterAction":"","facialExpression":"","objectInteraction":"","environmentalMotion":"","audioInstructions":"","dialogueOrVOInstruction":"","continuityRequirements":"","negativeConstraints":""}}],"audioPlan":[{"sceneId":"SC001","shotId":"SH001","category":"AMBIENT","speakerOrSource":"","content":"","audioSource":"POST_PRODUCTION"}],"publishingPackages":[{"platform":"YOUTUBE_16_9","aspectRatio":"16:9","title":"","hook":"","description":"","keywords":[],"subtitleStrategy":"","reframeNote":"","repurposeVariants":[]}]}
Yêu cầu: tiếng Việt tự nhiên, 3 hồi, khoảng 23-26 shot x 6-8 giây. Mỗi shot prompt bằng tiếng Anh độc lập, nhắc đủ phong cách 2D hoài niệm Việt Nam, nhận diện/trang phục canon, bối cảnh, hành động, camera, ánh sáng, continuity, negative. Chỉ dùng ID và dữ liệu trong Bible. Scene IDs SC001..., timeCode chỉ TIME-01..TIME-07. Không bịa asset/reference đã được duyệt. Ý tưởng: ${idea.trim()}
Pillar: ${pillar}; platform: ${targetPlatform}; engine: ${engine}
Series: ${JSON.stringify(series || {})}
CANON BIBLE: ${JSON.stringify(bibleData)}`);

    const today = new Date().toISOString().slice(0, 10);
    const epNum = Math.max(1, Number(nextEpisodeNumber) || 1);
    const epId = `EP-${String(epNum).padStart(3, '0')}`;
    const ratio = targetPlatform === 'YOUTUBE_16_9' ? '16:9' : '9:16';
    const validChars = new Set((bibleData.characters || []).map((x: any) => x.id));
    const validLocs = new Set((bibleData.locations || []).map((x: any) => x.id));
    const validProps = new Set((bibleData.props || []).map((x: any) => x.id));
    const rawScenes = Array.isArray(draft.scenes) ? draft.scenes : [];
    const scenes = rawScenes.map((s: any, i: number) => ({
      id: s.id || `SC${String(i + 1).padStart(3, '0')}`,
      act: ['ACT 1', 'ACT 2', 'ACT 3'].includes(s.act) ? s.act : (i === 0 ? 'ACT 1' : i === rawScenes.length - 1 ? 'ACT 3' : 'ACT 2'),
      durationSec: Number(s.durationSec) || 8, purpose: s.purpose || '',
      characterIds: (s.characterIds || []).filter((id: string) => validChars.has(id)),
      locationId: validLocs.has(s.locationId) ? s.locationId : (bibleData.locations[0]?.id || 'LOC-001'),
      timeCode: /^TIME-0[1-7]$/.test(s.timeCode) ? s.timeCode : 'TIME-02',
      action: s.action || '', emotion: s.emotion || '', cameraAngle: s.cameraAngle || '',
      lighting: s.lighting || '', audioCue: s.audioCue || '', prevLink: s.prevLink || '', nextLink: s.nextLink || '',
    }));
    const sceneMap = new Map(scenes.map((s: any) => [s.id, s]));
    const shots = (Array.isArray(draft.shots) ? draft.shots : []).map((sh: any, i: number) => {
      const scene = sceneMap.get(sh.sceneId) || scenes[0];
      const prompt = sh.veoPrompt || {};
      const characterIds = (sh.characterIds || scene?.characterIds || []).filter((id: string) => validChars.has(id));
      const sceneId = scene?.id || 'SC001';
      const shotId = `SH${String(i + 1).padStart(3, '0')}`;
      const durationSec = Math.min(8, Math.max(1, Number(sh.durationSec) || 7));
      const section = (key: string, fallback = '') => String(prompt[key] || fallback);
      const fullPromptEn = [
        '[2D ANIMATION MEDIUM LOCK]: Vietnamese nostalgic hand-drawn 2D cinematic animation, warm earthy palette, organic clean linework, subtle painterly texture.',
        `Scene goal: ${section('sceneGoal', sh.actionSummary)}`,
        `Character identity and appearance: ${section('characterIdentity', characterIds.join(', '))}. ${section('characterAppearance')}`,
        `Wardrobe: ${section('wardrobeInstruction')}`,
        `Environment: ${section('environment')}. ${section('timeAndLighting')}`,
        `Camera: ${section('cameraFraming')}, ${section('cameraMovement')}`,
        `Action and expression: ${section('characterAction', sh.actionSummary)}. ${section('facialExpression', sh.facialExpression)}`,
        `Object interaction and environmental motion: ${section('objectInteraction')}. ${section('environmentalMotion')}`,
        `Audio: ${section('audioInstructions')}. Dialogue: ${section('dialogueOrVOInstruction', sh.dialogueLine)}`,
        `Continuity: ${section('continuityRequirements', sh.continuityNotes)}`,
        `Negative constraints: ${section('negativeConstraints', 'no live action, no photorealism, no 3D CGI, no deformed hands or extra limbs')}`,
      ].join(' ');
      return {
        id: shotId, sceneId, startTime: '00:00:00', endTime: '00:00:00', durationSec,
        characterIds, locationId: validLocs.has(sh.locationId) ? sh.locationId : (scene?.locationId || 'LOC-001'),
        propIds: (sh.propIds || []).filter((id: string) => validProps.has(id)),
        timeCode: /^TIME-0[1-7]$/.test(sh.timeCode) ? sh.timeCode : (scene?.timeCode || 'TIME-02'),
        generationMode: ['TEXT_TO_VIDEO', 'IMAGE_TO_VIDEO', 'REFERENCE_BASED'].includes(sh.generationMode) ? sh.generationMode : 'REFERENCE_BASED',
        referenceAssets: [], actionSummary: sh.actionSummary || '', facialExpression: sh.facialExpression || '',
        dialogueLine: sh.dialogueLine || '', voiceOverLine: sh.voiceOverLine || '', speakerId: sh.speakerId,
        backgroundSound: sh.backgroundSound || '', soundEffects: sh.soundEffects || '', musicCue: sh.musicCue || '',
        transition: sh.transition || 'Hard Cut', continuityNotes: sh.continuityNotes || '', aspectRatio: ratio,
        engine, fileName: `MNV_S01_E${String(epNum).padStart(2, '0')}_${sceneId}_${shotId}_v001.mp4`,
        status: 'PROMPT_READY', qcStatus: 'NOT_CHECKED', retryCount: 0, qcVerified: false, qcNotes: 'Prompt draft; chưa tạo video hoặc QC asset thực tế.',
        veoPrompt: {
          sceneGoal: section('sceneGoal', sh.actionSummary), visualStyle: section('visualStyle', 'Vietnamese nostalgic hand-drawn 2D cinematic animation'),
          characterIdentity: section('characterIdentity', characterIds.join(', ')), characterAppearance: section('characterAppearance'),
          wardrobeInstruction: section('wardrobeInstruction'), referenceAssetsInstruction: section('referenceAssetsInstruction', 'Use only references supplied and approved by the project owner.'),
          environment: section('environment'), timeAndLighting: section('timeAndLighting'), cameraFraming: section('cameraFraming'),
          cameraMovement: section('cameraMovement'), characterAction: section('characterAction', sh.actionSummary),
          facialExpression: section('facialExpression', sh.facialExpression), objectInteraction: section('objectInteraction'),
          environmentalMotion: section('environmentalMotion'), audioInstructions: section('audioInstructions'),
          dialogueOrVOInstruction: section('dialogueOrVOInstruction', sh.dialogueLine),
          continuityRequirements: section('continuityRequirements', sh.continuityNotes),
          negativeConstraints: section('negativeConstraints', 'no live action, no photorealism, no 3D CGI, no deformed hands or extra limbs'), fullPromptEn,
        },
      };
    });
    let cursor = 0;
    const editingTimeline = shots.map((sh: any, i: number) => {
      const start = cursor; cursor += sh.durationSec;
      const tc = (n: number) => `00:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
      return { shotOrder: i + 1, shotId: sh.id, startTime: tc(start), endTime: tc(cursor), durationSec: sh.durationSec, videoAsset: `${sh.fileName} (PROMPT_READY)`, dialogueTrack: sh.dialogueLine || '—', voiceOverTrack: sh.voiceOverLine || '—', musicTrack: sh.musicCue || 'Giữ khoảng lặng tự nhiên', sfxTrack: sh.soundEffects || sh.backgroundSound || '—', transition: sh.transition, subtitleTrack: sh.dialogueLine || 'Không thoại', colorAdjustment: 'Mái Nhà Việt Warm Earth LUT', brandingCue: i === 0 ? 'Intro Mái Nhà Việt' : i === shots.length - 1 ? 'Outro Mái Nhà Việt' : 'Watermark theo cấu hình', notes: sh.continuityNotes };
    });
    const audioPlan = (Array.isArray(draft.audioPlan) ? draft.audioPlan : []).map((a: any, i: number) => ({
      id: `AUD-${String(i + 1).padStart(3, '0')}`, sceneId: a.sceneId || 'SC001', shotId: a.shotId || 'SH001',
      category: ['DIALOGUE', 'NARRATION', 'BGM', 'AMBIENT', 'SFX', 'ROOM_TONE', 'SILENCE'].includes(a.category) ? a.category : 'AMBIENT',
      speakerOrSource: a.speakerOrSource || '', regionAccent: a.regionAccent, content: a.content || '',
      audioSource: a.audioSource === 'VEO_NATIVE_OR_FLOW' ? 'VEO_NATIVE_OR_FLOW' : 'POST_PRODUCTION', silenceNote: a.silenceNote,
    }));
    const episode = {
      id: epId, universalEpisodeId: `MNV-S01-E${String(epNum).padStart(2, '0')}`, seasonId: 'SEASON_01', episodeNumber: epNum,
      version: 'v1.0-draft', lifecycleStatus: 'STORYBOARDING', operatingMode: 'MODE_03_PRE_PRODUCTION', createdAt: today, updatedAt: today,
      concept: {
        episodeTitle: draft.concept?.episodeTitle || 'Tập mới', logline: draft.concept?.logline || '', pillar,
        emotionalMessage: draft.concept?.emotionalMessage || '',
        characterIds: (draft.concept?.characterIds || []).filter((id: string) => validChars.has(id)),
        locationIds: (draft.concept?.locationIds || []).filter((id: string) => validLocs.has(id)),
        propIds: (draft.concept?.propIds || []).filter((id: string) => validProps.has(id)),
        conflict: draft.concept?.conflict || '', desiredOutcome: draft.concept?.desiredOutcome || '', synopsis: draft.concept?.synopsis || '',
        estimatedDurationSec: 180, targetPlatform,
        evaluation: { emotionalImpact: 8, relatability: 8, storyOriginality: 8, culturalAuthenticity: 9, characterDevelopment: 8, visualPotential: 8, audienceRetention: 8, productionFeasibility: 8, productionDifficulty: 'Trung bình', bibleCompatibility: 'Tương thích hoàn toàn', approvedForProduction: false },
      },
      acts: Array.isArray(draft.acts) ? draft.acts : [],
      fullScript: (draft.fullScript || []).map((s: any, i: number) => ({ id: `SCR-${String(i + 1).padStart(3, '0')}`, sceneId: s.sceneId || 'SC001', timeRange: s.timeRange || '', space: s.space || '', timeCode: /^TIME-0[1-7]$/.test(s.timeCode) ? s.timeCode : 'TIME-02', timeOfDay: s.timeOfDay || '', action: s.action || '', expression: s.expression || '', dialogue: s.dialogue || '', speakerId: s.speakerId, soundCue: s.soundCue || '' })),
      scenes, shots, audioPlan, editingTimeline,
      continuityChecklist: [], bibleValidation: { valid: true, checkedAt: today, conflicts: [], summary: 'Draft cần người dùng kiểm tra Bible và tính liên tục.' },
      approvalGates: ['GATE_01_SCRIPT', 'GATE_02_PRODUCTION', 'GATE_03_GENERATION', 'GATE_04_FINAL_RELEASE'].map((id, i) => ({ id, label: ['Gate 01 · Kịch bản', 'Gate 02 · Storyboard/Prompt', 'Gate 03 · Video render', 'Gate 04 · Phát hành'][i], description: 'Cần người dùng phê duyệt.', status: 'PENDING', note: 'Chờ phê duyệt.' })),
      qcScore: { characterConsistency: 0, storyQuality: 0, animationQuality: 0, visualQuality: 0, audioQuality: 0, editingQuality: 0, totalScore: 0, verdict: 'PENDING_INSPECTION', evaluatedOnActualAssets: false, notes: 'Chưa có video thực tế; không chấm giả lập.' },
      qcReport: [],
      publishingPackages: (draft.publishingPackages || []).map((p: any) => ({ ...p, keywords: p.keywords || [], repurposeVariants: p.repurposeVariants || [] })),
    };
    res.json({ episode });
  } catch (error) { errorResponse(res, error); }
});

app.post('/api/studio/rebuild-shot', async (req, res) => {
  try {
    const { shot, fixInstruction = '', bible, series } = req.body || {};
    if (!shot?.id) return res.status(400).json({ error: 'Thiếu dữ liệu shot cần sửa.' });
    const generated = await generateJson(`Sửa prompt cho shot ${shot.id} trong dự án MNV-001. Giữ nguyên nhân vật, địa điểm, đạo cụ và cốt truyện canon; chỉ áp dụng yêu cầu sửa nếu không xung đột Bible. Trả JSON {"actionSummary":"","continuityNotes":"","generationMode":"REFERENCE_BASED","veoPrompt":{các trường sceneGoal, visualStyle, characterIdentity, characterAppearance, wardrobeInstruction, referenceAssetsInstruction, environment, timeAndLighting, cameraFraming, cameraMovement, characterAction, facialExpression, objectInteraction, environmentalMotion, audioInstructions, dialogueOrVOInstruction, continuityRequirements, negativeConstraints, fullPromptEn}}.
Shot hiện tại: ${JSON.stringify(shot)}
Yêu cầu sửa: ${String(fixInstruction)}
Bible: ${JSON.stringify(bibleSummary(bible))}
Series: ${JSON.stringify(series || {})}`);
    if (!generated.veoPrompt?.fullPromptEn) return res.status(502).json({ error: 'Gemini không tạo đủ prompt cho shot.' });
    res.json(generated);
  } catch (error) { errorResponse(res, error); }
});

async function start() {
  const production = process.env.NODE_ENV === 'production';
  if (!production) {
    const vite = await createViteServer({ configFile: path.join(rootDir, 'vite.config.ts'), server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.join(rootDir, 'dist');
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.listen(port, '0.0.0.0', () => console.log(`Mái Nhà Việt Studio listening on http://localhost:${port}`));
}

start().catch((error) => { console.error('Server startup failed:', error); process.exit(1); });
