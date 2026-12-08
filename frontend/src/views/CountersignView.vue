<template>
  <section class="page countersign-page" :data-sheet="sheetId">
    <header class="page-head">
      <div>
        <h2>对照签收 · {{ detail.sheet?.defectCode ?? sheetId }}</h2>
        <p class="page-desc">
          同一组点位并排给出修复前后画面，签字冻结复核人实际看到的两张原图，签收结论回写缺陷待办。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/defect">返回缺陷登记</RouterLink>
        <button class="btn" data-testid="refresh" type="button" @click="reload">刷新</button>
      </div>
    </header>

    <p v-if="errorMessage" class="error-banner" data-testid="error">{{ errorMessage }}</p>

    <template v-if="detail.sheet">
      <div class="role-bar">
        <label class="role-field">
          <span>以谁的身份办理</span>
          <input v-model="actor" data-testid="actor-input" @change="switchActor" />
        </label>
        <div class="role-switch">
          <button
            v-for="item in actors"
            :key="item"
            class="role-chip"
            :class="{ active: actor === item }"
            type="button"
            :data-testid="`actor-${item}`"
            @click="actor = item; switchActor()"
          >
            {{ item }}
          </button>
        </div>
        <button class="btn primary" data-testid="open-session" type="button" @click="openSession">
          打开对照原图
        </button>
      </div>

      <div class="notice-grid">
        <article class="notice" data-testid="sheet-status">
          <span class="notice-label">对照单状态</span>
          <strong>{{ detail.sheet.status }}</strong>
          <small>版本 v{{ detail.sheet.version }}</small>
        </article>
        <article class="notice" data-testid="held-version">
          <span class="notice-label">我手里打开的版本</span>
          <strong>{{ readback?.heldVersion === null || readback?.heldVersion === undefined ? '未打开' : `v${readback.heldVersion}` }}</strong>
          <small>当前 v{{ readback?.currentVersion ?? detail.sheet.version }}</small>
        </article>
        <article class="notice" data-testid="next-actor">
          <span class="notice-label">接下来由谁办</span>
          <strong>{{ readback?.nextActor ?? '—' }}</strong>
          <small>{{ readback?.needsRetake ? '还需复拍' : '无需复拍' }}</small>
        </article>
      </div>

      <section class="pair-board" data-testid="pair-board">
        <div v-for="pair in detail.pairs" :key="pair.viewpoint" class="pair-row" :data-viewpoint="pair.viewpoint">
          <header class="pair-head">
            <h3>{{ pair.viewpoint }}</h3>
            <span class="pair-state" :class="pair.ok ? 'ok' : 'blocked'">
              {{ pair.ok ? '可对照' : pair.reason }}
            </span>
          </header>
          <div class="pair-grid">
            <article class="photo-col left" :data-testid="`left-${pair.viewpoint}`">
              <h4>缺陷受理时的照片</h4>
              <p class="col-hint">按原图编号列出，不能和别的设备的同名照片混用</p>
              <div class="photo-list">
                <button
                  v-for="photo in pair.acceptance"
                  :key="photo.id"
                  class="photo-card"
                  :class="{ selected: selectedBefore === photo.id, movable: photo.state !== '在册' }"
                  type="button"
                  :data-testid="`before-${pair.viewpoint}-${photo.id}`"
                  @click="chooseBefore(photo)"
                >
                  <span class="photo-thumb" aria-hidden="true">{{ photo.viewpoint }}</span>
                  <span class="photo-meta">
                    <strong>{{ photo.originalNo }}</strong>
                    <small>{{ photo.fileName }}</small>
                    <small>{{ photo.deviceCode }} · {{ photo.capturedAt }}</small>
                  </span>
                  <span class="photo-state" :data-state="photo.state">{{ photo.state }}</span>
                </button>
                <p v-if="!pair.acceptance.length" class="empty-line">没有该视角的受理照片</p>
              </div>
              <p v-for="item in pair.excludedSameName" :key="item.photo.id" class="same-name-warn" :data-testid="`excluded-${item.photo.id}`">
                {{ item.photo.fileName }}（{{ item.photo.deviceCode }}）— {{ item.reason }}
              </p>
            </article>

            <article class="photo-col right" :data-testid="`right-${pair.viewpoint}`">
              <h4>复拍件（按拍摄次序）</h4>
              <p class="col-hint">同名文件不算依据，只看设备编号与点位</p>
              <div class="photo-list">
                <button
                  v-for="photo in pair.retakes"
                  :key="photo.id"
                  class="photo-card"
                  :class="{ selected: selectedAfter === photo.id, movable: photo.state !== '在册' }"
                  type="button"
                  :data-testid="`after-${pair.viewpoint}-${photo.id}`"
                  :data-order="photo.shotOrder"
                  @click="chooseAfter(photo)"
                >
                  <span class="photo-thumb order" aria-hidden="true">#{{ photo.shotOrder }}</span>
                  <span class="photo-meta">
                    <strong>{{ photo.originalNo }}</strong>
                    <small>{{ photo.fileName }}</small>
                    <small>{{ photo.deviceCode }} · {{ photo.capturedAt }} · {{ photo.collector }}</small>
                  </span>
                  <span class="photo-state" :data-state="photo.state">{{ photo.state }}</span>
                </button>
                <p v-if="!pair.retakes.length" class="empty-line">还没有复拍件，需要接班人补拍</p>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section class="sign-panel" data-testid="sign-panel">
        <h3>签字</h3>
        <div class="sign-current">
          <div class="sign-shot">
            <span>修复前</span>
            <strong data-testid="sign-before">{{ beforeNo }}</strong>
          </div>
          <div class="sign-arrow" aria-hidden="true">→</div>
          <div class="sign-shot">
            <span>修复后</span>
            <strong data-testid="sign-after">{{ afterNo }}</strong>
          </div>
        </div>
        <p v-if="pairHint" class="pair-hint" data-testid="pair-hint">{{ pairHint }}</p>

        <div class="sign-actions">
          <label class="sign-conclusion">
            <span>签收结论</span>
            <select v-model="conclusion" data-testid="conclusion">
              <option value="通过">通过</option>
              <option value="退回更换">退回更换</option>
            </select>
          </label>
          <button class="btn primary" data-testid="submit-sign" type="button" :disabled="submitting" @click="sign">
            {{ submitting ? '签字中…' : '签字确认' }}
          </button>
        </div>
        <p v-if="signMessage" class="sign-message" data-testid="sign-message">{{ signMessage }}</p>
        <p class="sign-hint">重复提交同一次签收只保留首次签字编号；签字快照不随采集员的后续更正改变。</p>
      </section>

      <section class="work-panel" data-testid="work-panel">
        <h3>接班人与补拍</h3>
        <div class="work-row">
          <label class="role-field">
            <span>接班人</span>
            <input v-model="successor" data-testid="successor-input" />
          </label>
          <label class="role-field">
            <span>要补的画面</span>
            <select v-model="retakeViewpoint" data-testid="retake-viewpoint">
              <option value="近景">近景</option>
              <option value="全景">全景</option>
            </select>
          </label>
          <button class="btn" data-testid="claim" type="button" :disabled="!readback?.needsRetake" @click="claim">
            领取补拍画面
          </button>
          <button class="btn" data-testid="add-retake" type="button" @click="addRetake">登记复拍件</button>
          <button class="btn" data-testid="add-acceptance" type="button" @click="addAcceptance">补齐受理照片</button>
        </div>
        <p v-if="workMessage" class="sign-message" data-testid="work-message">{{ workMessage }}</p>

        <article v-if="claimRecord" class="claim-card" data-testid="claim-card">
          <header>
            <strong>{{ claimRecord.id }}</strong>
            <span>{{ claimRecord.successor }} · 依据签字 {{ claimRecord.signatureNo }} · {{ claimRecord.status }}</span>
          </header>
          <ul>
            <li v-for="item in claimRecord.required" :key="item.viewpoint" :data-viewpoint="item.viewpoint">
              <strong>{{ item.viewpoint }}</strong> — {{ item.reason }}
              <em v-if="item.rejectedOriginalNo">（{{ item.rejectedOriginalNo }}）</em>
            </li>
          </ul>
          <p v-if="!claimRecord.required.length" class="empty-line">该签字没有留下待补拍画面</p>
        </article>
      </section>

      <section class="lookup-panel" data-testid="signature-lookup">
        <h3>按签字编号回查原图</h3>
        <div class="work-row">
          <label class="role-field">
            <span>签字编号</span>
            <input v-model="lookupNo" data-testid="lookup-input" placeholder="例如 SIG-0008" />
          </label>
          <button class="btn" data-testid="lookup" type="button" @click="lookup">查这两张</button>
        </div>
        <div v-if="lookupResult" class="lookup-result" data-testid="lookup-result">
          <p v-if="!lookupResult.before">没有找到这个签字编号</p>
          <template v-else>
            <p>
              复核人 {{ lookupResult.signature?.reviewer }} 实际看到
              <strong data-testid="looked-before">{{ lookupResult.before.originalNo }}</strong>
              →
              <strong data-testid="looked-after">{{ lookupResult.after?.originalNo }}</strong>
            </p>
            <p v-if="lookupResult.rejected" data-testid="looked-rejected">
              此前退回：{{ lookupResult.rejected.originalNo }}
            </p>
            <ul class="resolved-list">
              <li v-for="item in lookupResult.resolved" :key="item.snapshot.originalNo" :data-state="item.state">
                {{ item.snapshot.originalNo }} · {{ item.state === '在册' ? '原件仍在册可用' : `原件${item.state}，仍按签字快照可查` }}
              </li>
            </ul>
          </template>
        </div>
      </section>

      <section class="ownership-panel" data-testid="ownership-panel">
        <h3>照片归属更正</h3>
        <p class="col-hint">采集员更正图片归属时，复核员手里已打开的对照单与快照不变；改动会记入回查。</p>
        <div class="work-row">
          <label class="role-field">
            <span>要更正的照片</span>
            <select v-model="ownershipPhotoId" data-testid="ownership-photo">
              <option :value="null">未选</option>
              <option v-for="photo in allPhotos" :key="photo.id" :value="photo.id">
                {{ photo.originalNo }} · {{ photo.fileName }} · {{ photo.defectCode }}
              </option>
            </select>
          </label>
          <label class="role-field">
            <span>更正为缺陷登记编号</span>
            <input v-model="ownershipTarget" data-testid="ownership-target" placeholder="例如 DEFE-0022" />
          </label>
          <button class="btn" data-testid="correct-ownership" type="button" @click="correctOwnershipOfPhoto">更正归属</button>
        </div>
        <p v-if="ownershipMessage" class="sign-message" data-testid="ownership-message">{{ ownershipMessage }}</p>
        <article class="todo-card" data-testid="defect-todo">
          <h4>缺陷待办回写</h4>
          <dl>
            <dt>签字编号</dt><dd>{{ defectTodo?.signatureNo ?? '—' }}</dd>
            <dt>签收结论</dt><dd>{{ defectTodo?.conclusion ?? '—' }}</dd>
            <dt>复拍状态</dt><dd>{{ defectTodo?.retakeState ?? '—' }}</dd>
            <dt>承办人</dt><dd>{{ defectTodo?.nextActor ?? '—' }}</dd>
          </dl>
        </article>
      </section>

      <section class="audit-panel" data-testid="audit-panel">
        <h3>办理回查</h3>
        <div class="audit-grid">
          <article class="audit-card">
            <h4>历次签字</h4>
            <ul>
              <li v-for="item in readback?.signatures ?? []" :key="item.signatureNo" :data-signature="item.signatureNo">
                <strong>{{ item.signatureNo }}</strong>
                <span>{{ item.conclusion }} · {{ item.viewpoint }}</span>
                <small>{{ item.beforeOriginalNo }} → {{ item.afterOriginalNo }}<template v-if="item.rejectedOriginalNo">，退回 {{ item.rejectedOriginalNo }}</template></small>
              </li>
              <li v-if="!readback?.signatures.length" class="empty-line">还没有签字</li>
            </ul>
          </article>
          <article class="audit-card">
            <h4>原件已被挪走</h4>
            <ul>
              <li v-for="item in readback?.movedEvidence ?? []" :key="item.originalNo" :data-testid="`moved-${item.originalNo}`">
                {{ item.originalNo }} · {{ item.state }} · 签字 {{ item.stillUsableBySignatureNo }} 仍可查
              </li>
              <li v-if="!readback?.movedEvidence.length" class="empty-line">签字覆盖的原件都还在册</li>
            </ul>
          </article>
          <article class="audit-card">
            <h4>打开后采集员改过归属</h4>
            <ul>
              <li v-for="item in readback?.concurrentOwnershipChanges ?? []" :key="item.id" :data-testid="`concurrent-${item.originalNo}`">
                {{ item.originalNo }}：{{ item.fromDefect }} → {{ item.toDefect }}（{{ item.actor || '本页修改' }}）
              </li>
              <li v-if="!readback?.concurrentOwnershipChanges.length" class="empty-line">没有并发改动</li>
            </ul>
          </article>
          <article class="audit-card">
            <h4>此前被退回的复拍件</h4>
            <ul>
              <li v-for="item in readback?.previousRejections ?? []" :key="item.originalNo" :data-testid="`rejected-${item.originalNo}`">
                {{ item.originalNo }} · 签字 {{ item.signatureNo }}
              </li>
              <li v-if="!readback?.previousRejections.length" class="empty-line">没有退回记录</li>
            </ul>
          </article>
        </div>
      </section>

      <footer class="page-foot">
        <span>对照单 {{ detail.sheet.id }} · 缺陷 {{ detail.sheet.defectCode }} · 点位 {{ detail.sheet.pointCode }}</span>
        <span>锁屏或刷新后，重新打开会回到同一组原图</span>
      </footer>
    </template>

    <p v-else class="empty-state">没有找到对照单 {{ sheetId }}，请先为缺陷建立对照。</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import { allRowsSync } from '@/data/local-store'
import {
  addAcceptancePhoto,
  addRetakePhoto,
  claimRetake as claimRetakeAction,
  correctOwnership,
  listDefectSheets,
  getClaimBySignature,
  getReviewSession,
  getSheetView,
  openReviewSession,
  photosCoveredBySignature,
  readback as readbackSheet,
  submitSignature,
} from '@/domain/countersign'
import type { RetakeClaim } from '@/data/countersign-types'

const route = useRoute()
const props = defineProps<{ sheetId?: string }>()
const sheetId = computed(() => String(props.sheetId ?? route.params.sheetId ?? ''))

const detail = ref(getSheetView(sheetId.value) ?? { sheet: null, pairs: [] })
const readbackValue = ref(readbackSheet(sheetId.value, '') ?? null)
const readback = computed(() => readbackValue.value)
const actor = ref('复核员')
const successor = ref('接班人丙')
const retakeViewpoint = ref<'近景' | '全景'>('近景')
const conclusion = ref<'通过' | '退回更换'>('通过')
const selectedBefore = ref<number | null>(null)
const selectedAfter = ref<number | null>(null)
const submitting = ref(false)
const errorMessage = ref('')
const signMessage = ref('')
const workMessage = ref('')
const lookupNo = ref('')
const lookupResult = ref<ReturnType<typeof photosCoveredBySignature> | null>(null)
const claimRecord = ref<RetakeClaim | null>(null)
const ownershipPhotoId = ref<number | null>(null)
const ownershipTarget = ref('')
const ownershipMessage = ref('')
const defectTodo = ref<null | { signatureNo: string; conclusion: string; retakeState: string; nextActor: string }>(null)
const actors = ['复核员', '现场采集员乙', '接班人丙']

function showError(error: unknown, fallback: string) {
  errorMessage.value = error instanceof Error ? error.message : fallback
}

function pickDefaultSelection() {
  const pairs = detail.value.pairs
  const firstBefore = pairs.flatMap((pair) => pair.acceptance).find((photo) => photo.state === '在册')
  const firstAfter = pairs.flatMap((pair) => pair.retakes).find((photo) => photo.state === '在册')
  if (selectedBefore.value === null && firstBefore) selectedBefore.value = firstBefore.id
  if (selectedAfter.value === null && firstAfter) selectedAfter.value = firstAfter.id
  // 优先沿用打开会话时的那两张
  const session = getReviewSession(sheetId.value, actor.value)
  if (session) {
    selectedBefore.value = session.beforePhotoId
    selectedAfter.value = session.afterPhotoId
  }
}

function reload() {
  errorMessage.value = ''
  detail.value = getSheetView(sheetId.value) ?? { sheet: null, pairs: [] }
  readbackValue.value = readbackSheet(sheetId.value, actor.value) ?? null
  loadDefectTodo()
  pickDefaultSelection()
  if (readbackValue.value) {
    successor.value = readbackValue.value.sheet.successor ?? successor.value
    const signatures = readbackValue.value.signatures
    if (signatures.length) claimRecord.value = getClaimBySignature(signatures[signatures.length - 1].signatureNo)
  }
}

function switchActor() {
  selectedBefore.value = null
  selectedAfter.value = null
  errorMessage.value = ''
  reload()
  lookupNo.value = ''
  lookupResult.value = null
}

function openSession() {
  errorMessage.value = ''
  try {
    const result = openReviewSession({
      sheetId: sheetId.value,
      reviewer: actor.value,
      beforePhotoId: selectedBefore.value ?? undefined,
      afterPhotoId: selectedAfter.value ?? undefined,
    })
    if (!result.ok) throw new Error(result.message)
    signMessage.value = result.message
    reload()
  } catch (error) {
    showError(error, '打开对照原图失败')
  }
}

function chooseBefore(photo: { id: number }) {
  selectedBefore.value = photo.id
}

function chooseAfter(photo: { id: number }) {
  selectedAfter.value = photo.id
}

function photoFor(id: number | null) {
  if (id === null) return null
  for (const pair of detail.value.pairs) {
    const found = [...pair.acceptance, ...pair.retakes].find((photo) => photo.id === id)
    if (found) return found
  }
  return null
}

const beforePhoto = computed(() => photoFor(selectedBefore.value))
const afterPhoto = computed(() => photoFor(selectedAfter.value))
const beforeNo = computed(() => beforePhoto.value?.originalNo ?? '未选')
const afterNo = computed(() => afterPhoto.value?.originalNo ?? '未选')

const pairHint = computed(() => {
  if (!beforePhoto.value || !afterPhoto.value) return '请选择修复前和修复后的照片'
  if (beforePhoto.value.viewpoint !== afterPhoto.value.viewpoint) return '前后两张不是同一视角，不能对照'
  if (beforePhoto.value.deviceCode !== afterPhoto.value.deviceCode) return '两张属于不同设备，不能组成对照'
  return ''
})

async function sign() {
  if (submitting.value) return
  submitting.value = true
  errorMessage.value = ''
  signMessage.value = ''
  try {
    if (!beforePhoto.value || !afterPhoto.value) throw new Error('请先选择修复前与修复后的照片')
    const version = getReviewSession(sheetId.value, actor.value)?.sheetVersion
    const result = submitSignature({
      sheetId: sheetId.value,
      reviewer: actor.value,
      requestKey: `${sheetId.value}|${actor.value}|${beforePhoto.value.originalNo}|${afterPhoto.value.originalNo}`,
      conclusion: conclusion.value,
      beforePhotoId: beforePhoto.value.id,
      afterPhotoId: afterPhoto.value.id,
      sheetVersionAtReview: version,
    })
    if (!result.ok) throw new Error(result.message)
    signMessage.value = result.message
    lookupNo.value = result.signatureNo
    lookupResult.value = photosCoveredBySignature(result.signatureNo)
    reload()
  } catch (error) {
    showError(error, '签字失败')
  } finally {
    submitting.value = false
  }
}

async function claim() {
  errorMessage.value = ''
  workMessage.value = ''
  try {
    const result = claimRetakeAction(sheetId.value, successor.value.trim())
    if (!result.ok) throw new Error(result.message)
    claimRecord.value = result.claim ?? null
    workMessage.value = result.message
    reload()
  } catch (error) {
    showError(error, '领取补拍画面失败')
  }
}

async function addRetake() {
  errorMessage.value = ''
  workMessage.value = ''
  try {
    const viewpoint = retakeViewpoint.value
    const result = addRetakePhoto({
      sheetId: sheetId.value,
      fileName: `${sheetId.value}-${viewpoint}-补拍.jpg`,
      viewpoint,
      collector: successor.value.trim(),
    })
    if (!result.ok) throw new Error(result.message)
    workMessage.value = result.message
    reload()
  } catch (error) {
    showError(error, '登记复拍件失败')
  }
}

function addAcceptance() {
  errorMessage.value = ''
  workMessage.value = ''
  try {
    const viewpoint = retakeViewpoint.value
    const result = addAcceptancePhoto({
      sheetId: sheetId.value,
      fileName: `${sheetId.value}-${viewpoint}-受理补照.jpg`,
      viewpoint,
    })
    if (!result.ok) throw new Error(result.message)
    workMessage.value = result.message
    reload()
  } catch (error) {
    showError(error, '补充受理照片失败')
  }
}

const allPhotos = computed(() => detail.value.pairs.flatMap((pair) => [...pair.acceptance, ...pair.retakes]))

function correctOwnershipOfPhoto() {
  errorMessage.value = ''
  ownershipMessage.value = ''
  try {
    if (ownershipPhotoId.value === null) throw new Error('请先选择要更正的照片')
    const result = correctOwnership(ownershipPhotoId.value, ownershipTarget.value.trim(), actor.value)
    if (!result.ok) throw new Error(result.message)
    ownershipMessage.value = result.message
    reload()
  } catch (error) {
    showError(error, '更正归属失败')
  }
}

function loadDefectTodo() {
  const rows = listDefectSheets()
  const matched = rows.find((row) => row.sheetId === sheetId.value)
  if (!matched) { defectTodo.value = null; return }
  const all = allRowsSync()['defect'] ?? []
  const row = all.find((item) => String(item['登记编号'] ?? '') === matched.defectCode)
  if (!row) { defectTodo.value = null; return }
  defectTodo.value = {
    signatureNo: String(row['签字编号'] ?? ''),
    conclusion: String(row['签收结论'] ?? ''),
    retakeState: String(row['复拍状态'] ?? ''),
    nextActor: String(row['承办人'] ?? ''),
  }
}

function lookup() {
  errorMessage.value = ''
  lookupResult.value = photosCoveredBySignature(lookupNo.value.trim())
}

// 首屏就选好默认的前后两张，刷新重进也直接落到同一组原图。
const initialSession = getReviewSession(sheetId.value, actor.value)
if (initialSession) {
  selectedBefore.value = initialSession.beforePhotoId
  selectedAfter.value = initialSession.afterPhotoId
}
reload()
onMounted(reload)
</script>
