import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, setDoc, writeBatch } from "firebase/firestore";
import { auth, db, firebaseReady } from "./firebase";
import { LayoutDashboard, ReceiptText, Wallet, LogOut, Plus, Search, Download, X, Pencil, Trash2, ShieldCheck, ImagePlus, Upload, ClipboardPaste, FileDown } from "lucide-react";
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ImageRun } from "docx";

const money = n => new Intl.NumberFormat("zh-TW", { style: "currency", currency: "TWD", maximumFractionDigits: 0 }).format(Number(n || 0));
const today = () => new Date().toISOString().slice(0, 10);
const blankLine = () => ({ item: "", purpose: "", location: "", photo: "" });
const blank = { buyer: "", invoiceDate: today(), invoiceAmount: "", invoiceNo: "", lineItems: [blankLine()] };
const getLines = record => Array.isArray(record.lineItems) && record.lineItems.length ? record.lineItems : [{ item: record.item || "", purpose: record.purpose || "", location: record.location || "", photo: record.photo || "" }];

async function preparePhoto(file) {
  if (!file || !file.type.startsWith("image/")) throw new Error("請選擇圖片檔案。");
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = source;
  });
  const scale = Math.min(1, 1100 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  let quality = 0.78;
  let result = canvas.toDataURL("image/jpeg", quality);
  while (result.length > 180000 && quality > 0.25) {
    quality -= 0.08;
    result = canvas.toDataURL("image/jpeg", quality);
  }
  if (result.length > 190000) throw new Error("圖片仍太大，請改用較小的圖片或先裁切後再上傳。");
  return result;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [userAccounts, setUserAccounts] = useState([]);
  const [items, setItems] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [page, setPage] = useState("dashboard");
  const activeCategory = page === "teachingMaterials" ? "teachingMaterials" : "expense";
  const categoryTitle = activeCategory === "teachingMaterials" ? "教學耗材" : "雜支";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blank);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [selectedMoveIds, setSelectedMoveIds] = useState([]);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [budgetInput, setBudgetInput] = useState("");
  const [budgetType, setBudgetType] = useState("補助款");
  const [budgetCategory, setBudgetCategory] = useState("expense");
  const [yearDraft, setYearDraft] = useState("");
  const [yearEdit, setYearEdit] = useState(null);
  const [buyerDraft, setBuyerDraft] = useState("");
  const [locationDraft, setLocationDraft] = useState("");
  const fileInput = useRef([]);

  useEffect(() => {
    if (!firebaseReady) return;
    return onAuthStateChanged(auth, setUser);
  }, []);

  useEffect(() => {
    if (!user || !db) { setProfile(null); setItems([]); return; }
    const stopProfile = onSnapshot(doc(db, "users", user.uid), snap => {
      if (snap.exists()) setProfile(snap.data());
      else {
        setProfile({ role: "viewer", email: user.email || "" });
        setDoc(doc(db, "users", user.uid), { role: "viewer", email: user.email || "", createdAt: serverTimestamp() }, { merge: true })
          .catch(e => setError("建立使用者資料失敗，請確認 Firestore 安全規則：" + e.message));
      }
    }, e => setError(e.message));
    const stopItems = onSnapshot(collection(db, "purchases"), snap => setItems(snap.docs.map(d => ({ id: d.id, ...d.data() }))), e => setError("讀取採購資料失敗，請確認 Firestore 已建立及安全規則已部署。"));
    const stopBudgets = onSnapshot(collection(db, "budgets"), snap => setBudgets(snap.docs.map(d => ({ id: d.id, ...d.data() }))), e => setError(e.message));
    return () => { stopProfile(); stopItems(); stopBudgets(); };
  }, [user]);

  const role = profile?.role || "viewer";
  const canEdit = role === "admin" || role === "staff";
  const isAdmin = role === "admin";
  useEffect(() => {
    if (!isAdmin || !db) { setUserAccounts([]); return; }
    const stopUsers = onSnapshot(collection(db, "users"), snap => setUserAccounts(snap.docs.map(d => ({ id: d.id, ...d.data() }))), e => setError("讀取帳號權限失敗：" + e.message));
    return () => stopUsers();
  }, [isAdmin]);
  const filtered = useMemo(() => items.filter(x => (x.category || "expense") === activeCategory && String(x.invoiceDate || x.purchaseDate || "").startsWith(year) && [x.buyer,x.invoiceNo,...getLines(x).flatMap(v=>[v.item,v.purpose,v.location])].join(" ").toLowerCase().includes(search.toLowerCase())).sort((a,b) => { const timeA = a.createdAt?.toMillis?.() ?? (a.createdAt?.seconds ? a.createdAt.seconds * 1000 : Number.MAX_SAFE_INTEGER); const timeB = b.createdAt?.toMillis?.() ?? (b.createdAt?.seconds ? b.createdAt.seconds * 1000 : Number.MAX_SAFE_INTEGER); return timeA - timeB; }), [items, year, search, activeCategory]);
  const total = filtered.reduce((s,x) => s + Number(x.invoiceAmount || 0), 0);
  const dashboardSummary = ["expense", "teachingMaterials"].map(category => {
    const label = category === "expense" ? "雜支" : "教材耗材";
    const spent = items.filter(x => (x.category || "expense") === category && String(x.invoiceDate || x.purchaseDate || "").startsWith(year)).reduce((sum, x) => sum + Number(x.invoiceAmount || 0), 0);
    const count = items.filter(x => (x.category || "expense") === category && String(x.invoiceDate || x.purchaseDate || "").startsWith(year)).length;
    const approved = budgets.filter(x => String(x.year) === year && x.id !== "system-options" && (x.category || (x.fundType === "教材耗材" ? "teachingMaterials" : "expense")) === category).reduce((sum, x) => sum + Number(x.amount || 0), 0);
    return { category, label, spent, count, approved, remaining: approved - spent };
  });
  const reimbursed = 0;
  const pending = total;
  const allYearBudgets = budgets.filter(x => String(x.year) === year && x.id !== "system-options");
  const yearBudgets = allYearBudgets.filter(x => {
    const category = x.category || (x.fundType === "教材耗材" ? "teachingMaterials" : "expense");
    return category === budgetCategory;
  });
  const budget = yearBudgets.reduce((sum, x) => sum + Number(x.amount || 0), 0);
  const selectedBudget = yearBudgets.find(x => (x.fundType || "補助款") === budgetType || (budgetCategory === "teachingMaterials" && budgetType === "補助款" && x.fundType === "教材耗材"));
  const budgetSpent = items.filter(x => (x.category || "expense") === budgetCategory && String(x.invoiceDate || x.purchaseDate || "").startsWith(year)).reduce((sum, x) => sum + Number(x.invoiceAmount || 0), 0);
  const optionDoc = budgets.find(x => x.id === "system-options");
  const buyerOptions = optionDoc?.buyerOptions || [];
  const locationOptions = optionDoc?.locationOptions || [];
  const yearOptions = [...new Set((Array.isArray(optionDoc?.yearOptions) ? optionDoc.yearOptions : ["2026","2027"]).map(String))].sort((a,b)=>Number(b)-Number(a));
  const currentCalendarYear = new Date().getFullYear();
  const eligibleYears = yearOptions.filter(value => Number(value) <= currentCalendarYear);
  const defaultYear = eligibleYears[0] || String(currentCalendarYear);

  useEffect(() => {
    setYear(defaultYear);
  }, [defaultYear]);

  useEffect(() => {
    if (!isAdmin || !optionDoc || optionDoc.yearOptionsRestored === true) return;
    const restoredYears = [...new Set(["2026", "2027", ...(Array.isArray(optionDoc.yearOptions) ? optionDoc.yearOptions : [])].map(String))];
    setDoc(doc(db, "budgets", "system-options"), {
      year: "system-options",
      buyerOptions: optionDoc.buyerOptions || [],
      locationOptions: optionDoc.locationOptions || [],
      yearOptions: restoredYears,
      yearOptionsRestored: true,
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(e => setError("復原年度選單失敗：" + e.message));
  }, [isAdmin, optionDoc?.id, optionDoc?.yearOptionsRestored]);

  async function handleAuth(e) {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      if (authMode === "login") await signInWithEmailAndPassword(auth, email, password);
      else await createUserWithEmailAndPassword(auth, email, password);
    } catch (e) { setError(e.code === "auth/invalid-credential" ? "帳號或密碼錯誤。" : e.message); }
    finally { setBusy(false); }
  }

  function openNew() { setEditing(null); setForm({ ...blank, invoiceDate: today(), lineItems: [blankLine()] }); setFormOpen(true); }
  function openEdit(item) { setEditing(item); setForm({ buyer: item.buyer || "", invoiceDate: item.invoiceDate || today(), invoiceAmount: item.invoiceAmount ?? "", invoiceNo: item.invoiceNo || "", lineItems: getLines(item).map(v=>({...blankLine(),...v})) }); setFormOpen(true); }
  async function receivePhoto(file, index) {
    try {
      const photo = await preparePhoto(file);
      setForm(current => ({ ...current, lineItems: current.lineItems.map((v,i)=>i===index?{...v,photo}:v) }));
      setError("");
    } catch (e) { setError(e.message || "圖片讀取失敗，請再試一次。"); }
    if (fileInput.current) fileInput.current.value = "";
  }
  function handlePaste(e, index) {
    const imageItem = Array.from(e.clipboardData?.items || []).find(item => item.type.startsWith("image/"));
    if (!imageItem) return;
    e.preventDefault();
    const file = imageItem.getAsFile();
    if (file) receivePhoto(file, index);
  }
  function updateLine(index, key, value) { setForm(current=>({...current,lineItems:current.lineItems.map((v,i)=>i===index?{...v,[key]:value}:v)})); }
  function addLine() { setForm(current=>({...current,lineItems:[...current.lineItems,blankLine()]})); }
  function removeLine(index) { setForm(current=>({...current,lineItems:current.lineItems.length===1?current.lineItems:[...current.lineItems.filter((_,i)=>i!==index)]})); }

  async function downloadWord(records) {
    try {
      const selectedRecords = Array.isArray(records) ? records : [records];
      const border = { style: "single", size: 6, color: "7F8C99" };
      const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };
      const font = "標楷體";
      const metaWidths = [1656, 2952, 1656, 2952];
      const detailWidths = [691, 1944, 2088, 2232, 2261];
      const makeCell = (value, options = {}) => new TableCell({
        width: { size: options.width || 1800, type: WidthType.DXA },
        verticalAlign: "center",
        shading: options.fill ? { fill: options.fill, type: "clear" } : undefined,
        margins: options.margins || { top: 120, bottom: 120, left: 70, right: 70 },
        children: [new Paragraph({
          alignment: options.align || "center",
          spacing: { before: 40, after: 40 },
          children: [new TextRun({ text: String(value ?? ""), font, size: options.size || 18, bold: !!options.bold, color: options.color || "000000" })]
        })]
      });
      const children = [];
      selectedRecords.forEach((record, recordIndex) => {
        const lines = getLines(record);
        const metaRows = [
          new TableRow({ children: [
            makeCell("採購人", { width: metaWidths[0], fill: "D9EAF7", bold: true, size: 20 }),
            makeCell(record.buyer || "", { width: metaWidths[1], align: "left", size: 20 }),
            makeCell("發票日期", { width: metaWidths[2], fill: "D9EAF7", bold: true, size: 20 }),
            makeCell(record.invoiceDate || "", { width: metaWidths[3], align: "left", size: 20 })
          ] }),
          new TableRow({ children: [
            makeCell("發票金額", { width: metaWidths[0], fill: "D9EAF7", bold: true, size: 20 }),
            makeCell(money(record.invoiceAmount), { width: metaWidths[1], align: "left", size: 20 }),
            makeCell("發票號碼", { width: metaWidths[2], fill: "D9EAF7", bold: true, size: 20 }),
            makeCell(record.invoiceNo || "", { width: metaWidths[3], align: "left", size: 20 })
          ] })
        ];
        const headers = ["項次", "用品名稱／規格", "用品照片", "用途說明", "擺放（使用）地點"];
        const detailRows = [new TableRow({ tableHeader: true, children: headers.map((v, i) => makeCell(v, { width: detailWidths[i], fill: "1F4E79", bold: true, color: "FFFFFF", size: 18, margins: { top: 130, bottom: 130, left: 55, right: 55 } })) })];
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          let photoParagraph = new Paragraph({ text: "" });
          if (line.photo && line.photo.startsWith("data:image/")) {
            const bytes = Uint8Array.from(atob(line.photo.split(",")[1]), ch => ch.charCodeAt(0));
            photoParagraph = new Paragraph({ alignment: "center", children: [new ImageRun({ data: bytes, transformation: { width: 95, height: 72 } })] });
          }
          const photoCell = new TableCell({ width: { size: detailWidths[2], type: WidthType.DXA }, verticalAlign: "center", margins: { top: 120, bottom: 120, left: 70, right: 70 }, children: [photoParagraph] });
          detailRows.push(new TableRow({ height: { value: 2088, rule: "atLeast" }, children: [
            makeCell(i + 1, { width: detailWidths[0], size: 18 }),
            makeCell(line.item || "", { width: detailWidths[1], size: 18 }),
            photoCell,
            makeCell(line.purpose || "", { width: detailWidths[3], size: 18 }),
            makeCell(line.location || "", { width: detailWidths[4], size: 18 })
          ] }));
        }
        children.push(
          new Paragraph({ alignment: "center", spacing: { before: 0, after: 240 }, children: [new TextRun({ text: `${record.category === "teachingMaterials" ? "教學耗材" : "雜支"}用品採購及核銷紀錄表`, font, size: 36, bold: true, color: "1F4E79" })] }),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: metaWidths, borders, rows: metaRows }),
          new Paragraph({ text: "", spacing: { after: 40 } }),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: detailWidths, borders, rows: detailRows }),
          new Paragraph({ spacing: { before: 160, after: 40 }, children: [new TextRun({ text: "核銷檢附資料：請依規定檢附發票或收據，並填寫用品用途及實際擺放（使用）地點。", font, size: 18, color: "595959" })] })
        );
      });
      const docxFile = new Document({ sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 792, bottom: 792, left: 792, right: 792 } } }, children }] });
      const blob = await Packer.toBlob(docxFile);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = selectedRecords.length === 1
        ? `${selectedRecords[0].category === "teachingMaterials" ? "教學耗材" : "雜支"}用品採購及核銷紀錄表_${selectedRecords[0].invoiceNo || selectedRecords[0].invoiceDate || "未命名"}.docx`
        : `${selectedRecords[0].category === "teachingMaterials" ? "教學耗材" : "雜支"}用品採購及核銷紀錄表_合併${selectedRecords.length}筆.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError("Word 檔案產生失敗：" + e.message); }
  }

  function toggleSelected(id) {
    setSelectedIds(current => current.includes(id) ? current.filter(v => v !== id) : [...current, id]);
  }
  function toggleAllSelected(checked) {
    setSelectedIds(current => checked ? [...new Set([...current, ...filtered.map(x => x.id)])] : current.filter(id => !filtered.some(x => x.id === id)));
  }
  async function downloadSelectedWord() {
    const records = filtered.filter(x => selectedIds.includes(x.id));
    if (!records.length) { setError("請先勾選要合併下載的採購紀錄。"); return; }
    await downloadWord(records);
  }

  async function savePurchase(e) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const validLines = form.lineItems.map(v=>({...v,item:v.item.trim(),purpose:v.purpose.trim(),location:v.location.trim()}));
      if (!form.buyer) throw new Error("請選擇採購人。");
      if (!validLines.length || validLines.some(v=>!v.item || !v.purpose || !v.location)) throw new Error("請完整填寫每個品項的名稱、用途及選擇擺放地點。");
      if (JSON.stringify(validLines).length > 850000) throw new Error("同一張發票的照片總容量過大，請減少照片或先縮小圖片後再儲存。");
      const payload = { category: editing?.category || activeCategory, buyer: form.buyer, invoiceDate: form.invoiceDate, invoiceAmount: Number(form.invoiceAmount || 0), invoiceNo: form.invoiceNo, lineItems: validLines, item: validLines[0].item, purpose: validLines[0].purpose, location: validLines[0].location, photo: validLines[0].photo || "", updatedAt: serverTimestamp(), createdBy: editing?.createdBy || user.uid };
      if (editing) await updateDoc(doc(db, "purchases", editing.id), payload);
      else await addDoc(collection(db, "purchases"), { ...payload, createdAt: serverTimestamp() });
      setFormOpen(false); setEditing(null); setForm({ ...blank, lineItems: [blankLine()] });
    } catch (e) { setError("儲存失敗：" + e.message + "。請確認 Firestore 與使用者角色設定。"); }
    finally { setBusy(false); }
  }

  async function removeItem(item) {
    if (!isAdmin || !confirm("確定刪除此筆採購紀錄？")) return;
    try { await deleteDoc(doc(db, "purchases", item.id)); } catch (e) { setError(e.message); }
  }

  function toggleMoveSelected(id) {
    setSelectedMoveIds(current => current.includes(id) ? current.filter(v => v !== id) : [...current, id]);
  }

  function toggleAllMoveSelected(checked) {
    setSelectedMoveIds(current => checked
      ? [...new Set([...current, ...filtered.map(x => x.id)])]
      : current.filter(id => !filtered.some(x => x.id === id)));
  }

  async function moveSelectedToTeachingMaterials() {
    if (!isAdmin || busy) return;
    const records = filtered.filter(x => selectedMoveIds.includes(x.id) && (x.category || "expense") === "expense");
    if (!records.length) {
      setError("請先勾選要移動的雜支紀錄。");
      return;
    }
    const detail = records.map((x, i) => `${i + 1}. ${x.invoiceDate || x.purchaseDate || "未填日期"}｜${x.invoiceNo || "無發票號碼"}｜${getLines(x).map(v => v.item).filter(Boolean).join("、") || "未填品項"}`).join("\\n");
    if (!confirm("確定將勾選的以下 " + records.length + " 筆紀錄移至「教材耗材紀錄」？\\n\\n" + detail + "\\n\\n只會變更分類，不會刪除或修改發票、照片及用途資料。")) return;
    setBusy(true);
    setError("");
    try {
      const batch = writeBatch(db);
      records.forEach(x => batch.update(doc(db, "purchases", x.id), { category: "teachingMaterials", updatedAt: serverTimestamp() }));
      await batch.commit();
      setSelectedMoveIds([]);
      setSelectedIds([]);
      setError("已將勾選的 " + records.length + " 筆紀錄移至「教材耗材紀錄」。");
    } catch (e) {
      setError("移動紀錄失敗：" + e.message);
    } finally {
      setBusy(false);
    }
  }

  async function moveSelectedToExpenses() {
    if (!isAdmin || busy) return;
    const records = filtered.filter(x => selectedMoveIds.includes(x.id) && x.category === "teachingMaterials");
    if (!records.length) {
      setError("請先勾選要移回雜支的教材耗材紀錄。");
      return;
    }
    const detail = records.map((x, i) => `${i + 1}. ${x.invoiceDate || x.purchaseDate || "未填日期"}｜${x.invoiceNo || "無發票號碼"}｜${getLines(x).map(v => v.item).filter(Boolean).join("、") || "未填品項"}`).join("\\n");
    if (!confirm("確定將勾選的以下 " + records.length + " 筆紀錄移回「雜支紀錄」？\\n\\n" + detail + "\\n\\n只會變更分類，不會刪除或修改發票、照片及用途資料。")) return;
    setBusy(true);
    setError("");
    try {
      const batch = writeBatch(db);
      records.forEach(x => batch.update(doc(db, "purchases", x.id), { category: "expense", updatedAt: serverTimestamp() }));
      await batch.commit();
      setSelectedMoveIds([]);
      setSelectedIds([]);
      setError("已將勾選的 " + records.length + " 筆紀錄移回「雜支紀錄」。");
    } catch (e) {
      setError("移回雜支失敗：" + e.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeUserRole(account, nextRole) {
    if (!isAdmin || !["admin", "staff", "viewer"].includes(nextRole)) return;
    if (account.id === user.uid) { setError("為避免失去管理權限，無法直接修改目前登入帳號的角色。"); return; }
    const adminCount = userAccounts.filter(x => x.role === "admin").length;
    if (account.role === "admin" && nextRole !== "admin" && adminCount <= 1) { setError("系統至少需要保留一位管理者。"); return; }
    try {
      await updateDoc(doc(db, "users", account.id), { role: nextRole, updatedAt: serverTimestamp() });
      setError("");
    } catch (e) { setError("調整帳號權限失敗：" + e.message); }
  }

  function openSettings() { setBuyerDraft(buyerOptions.join("\n")); setLocationDraft(locationOptions.join("\n")); setPage("settings"); }

  async function saveOptions() {
    if (!isAdmin) return;
    const clean = value => [...new Set(value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean))];
    try {
      await setDoc(doc(db, "budgets", "system-options"), { year: "system-options", buyerOptions: clean(buyerDraft), locationOptions: clean(locationDraft), yearOptions: optionDoc?.yearOptions || [], updatedAt: serverTimestamp() }, { merge: true });
      setError("");
    } catch (e) { setError("儲存選單設定失敗：" + e.message); }
  }

  async function addYear() {
    if (!isAdmin) return;
    const value = yearDraft.trim();
    if (!/^\d{4}$/.test(value) || Number(value) < 2000 || Number(value) > 2100) { setError("請輸入 2000 至 2100 之間的四位數年度。"); return; }
    if (yearOptions.includes(value)) { setYear(value); setYearDraft(""); setError(""); return; }
    try {
      await setDoc(doc(db, "budgets", "system-options"), { year: "system-options", buyerOptions, locationOptions, yearOptions: [...yearOptions, value], updatedAt: serverTimestamp() }, { merge: true });
      setYear(value); setYearDraft(""); setError("");
    } catch (e) { setError("新增年度失敗：" + e.message); }
  }

  function startEditYear(oldValue) {
    if (!isAdmin) return;
    const records = budgets.filter(x => String(x.year) === String(oldValue) && x.id !== "system-options");
    const expenseRecords = records.filter(x => (x.category || (x.fundType === "教材耗材" ? "teachingMaterials" : "expense")) === "expense");
    const teachingRecords = records.filter(x => (x.category || (x.fundType === "教材耗材" ? "teachingMaterials" : "expense")) === "teachingMaterials");
    const getAmount = (list, type) => list.find(x => (x.fundType || "補助款") === type || (type === "補助款" && x.fundType === "教材耗材"));
    const expenseSubsidy = getAmount(expenseRecords, "補助款");
    const expenseMatching = getAmount(expenseRecords, "配合款");
    const teachingSubsidy = getAmount(teachingRecords, "補助款");
    const teachingMatching = getAmount(teachingRecords, "配合款");
    setYearEdit({
      oldYear: String(oldValue),
      year: String(oldValue),
      expenseSubsidy: expenseSubsidy ? String(expenseSubsidy.amount ?? 0) : "0",
      expenseMatching: expenseMatching ? String(expenseMatching.amount ?? 0) : "0",
      teachingSubsidy: teachingSubsidy ? String(teachingSubsidy.amount ?? 0) : "0",
      teachingMatching: teachingMatching ? String(teachingMatching.amount ?? 0) : "0"
    });
    setError("");
  }

  async function saveYearEdit() {
    if (!isAdmin || !yearEdit) return;
    const value = yearEdit.year.trim();
    if (!/^\d{4}$/.test(value) || Number(value) < 2000 || Number(value) > 2100) { setError("請輸入 2000 至 2100 之間的四位數年度。"); return; }
    if (value !== yearEdit.oldYear && yearOptions.includes(value)) { setError("此年度已存在，請勿重複新增。"); return; }
    if ([yearEdit.expenseSubsidy, yearEdit.expenseMatching, yearEdit.teachingSubsidy, yearEdit.teachingMatching].some(v => v.trim() === "" || !Number.isFinite(Number(v)) || Number(v) < 0)) { setError("四項經費請輸入有效的非負數字。"); return; }
    try {
      const nextOptions = [...new Set(yearOptions.map(y => y === yearEdit.oldYear ? value : y))];
      await setDoc(doc(db, "budgets", "system-options"), { year: "system-options", buyerOptions, locationOptions, yearOptions: nextOptions, updatedAt: serverTimestamp() }, { merge: true });
      for (const entry of [
        { category: "expense", fundType: "補助款", amount: yearEdit.expenseSubsidy },
        { category: "expense", fundType: "配合款", amount: yearEdit.expenseMatching },
        { category: "teachingMaterials", fundType: "補助款", amount: yearEdit.teachingSubsidy },
        { category: "teachingMaterials", fundType: "配合款", amount: yearEdit.teachingMatching }
      ]) {
        const existing = budgets.find(x => String(x.year) === yearEdit.oldYear && x.id !== "system-options" &&
          ((x.category || (x.fundType === "教材耗材" ? "teachingMaterials" : "expense")) === entry.category) &&
          ((x.fundType || "補助款") === entry.fundType || (entry.category === "teachingMaterials" && entry.fundType === "補助款" && x.fundType === "教材耗材")));
        if (existing) await updateDoc(doc(db, "budgets", existing.id), { year: Number(value), amount: Number(entry.amount), category: entry.category, fundType: entry.fundType });
        else await addDoc(collection(db, "budgets"), { year: Number(value), amount: Number(entry.amount), category: entry.category, fundType: entry.fundType });
      }
      if (year === yearEdit.oldYear) setYear(value);
      setYearEdit(null);
      setError("");
    } catch (e) { setError("儲存年度及核定經費失敗：" + e.message); }
  }

  async function deleteYear(value) {
    if (!isAdmin) return;
    if (!confirm("確定從年度選單移除此年度？此操作只會移除選單，不會刪除既有採購紀錄或經費資料。")) return;
    try {
      const nextOptions = yearOptions.filter(y => y !== value);
      await setDoc(doc(db, "budgets", "system-options"), { year: "system-options", buyerOptions, locationOptions, yearOptions: nextOptions, updatedAt: serverTimestamp() }, { merge: true });
      if (year === value) setYear("2026");
      setError("");
    } catch (e) { setError("刪除年度選單項目失敗：" + e.message); }
  }

  async function saveBudget() {
    if (!isAdmin || budgetInput === "" || Number(budgetInput) < 0) return;
    try {
      const found = yearBudgets.find(x => (x.fundType || "補助款") === budgetType || (budgetCategory === "teachingMaterials" && budgetType === "補助款" && x.fundType === "教材耗材"));
      if (found) await updateDoc(doc(db, "budgets", found.id), { amount: Number(budgetInput), category: budgetCategory, fundType: budgetType });
      else await addDoc(collection(db, "budgets"), { year: Number(year), amount: Number(budgetInput), category: budgetCategory, fundType: budgetType });
      setBudgetInput("");
    } catch (e) { setError("更新年度預算失敗：" + e.message); }
  }

  if (!firebaseReady) return <div className="setup"><div className="setup-card"><div className="brand-mark">RR</div><h1>資源教室雜支/教材耗材管理系統</h1><p>尚未完成 Firebase 前端設定。</p><ol><li>複製 .env.example 並命名為 .env.local</li><li>填入 Firebase Web App 的六項設定</li><li>重新啟動 npm run dev</li></ol></div></div>;

  if (!user) return <div className="login-wrap"><form className="login-card" onSubmit={handleAuth}><div className="brand-mark">RR</div><p className="eyebrow">RESOURCE ROOM</p><h1>資源教室雜支/教材耗材管理系統</h1><p className="muted">採購紀錄管理</p><label>電子郵件<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label><label>密碼<input type="password" required minLength="6" value={password} onChange={e=>setPassword(e.target.value)} placeholder="至少 6 個字元"/></label><button className="primary full" disabled={busy}>{busy ? "處理中…" : authMode === "login" ? "登入系統" : "建立帳號"}</button><button type="button" className="link-button" onClick={()=>setAuthMode(authMode==="login"?"register":"login")}>{authMode==="login"?"尚未有帳號？建立帳號":"已有帳號？返回登入"}</button>{error&&<p className="error">{error}</p>}</form></div>;

  return <div className="app-shell">
    <aside className="sidebar"><div className="brand"><div className="brand-mark small">RR</div><div><b>資源教室</b><span>雜支／教材耗材管理系統</span></div></div><nav><button className={page==="dashboard"?"active":""} onClick={()=>setPage("dashboard")}><LayoutDashboard size={18}/>總覽儀表板</button><button className={page==="purchases"?"active":""} onClick={()=>{setPage("purchases");setSearch("");setSelectedIds([]);}}><ReceiptText size={18}/>雜支紀錄</button><button className={page==="teachingMaterials"?"active":""} onClick={()=>{setPage("teachingMaterials");setSearch("");setSelectedIds([]);}}><ReceiptText size={18}/>教材耗材紀錄</button><button className={page==="budget"?"active":""} onClick={()=>setPage("budget")}><Wallet size={18}/>年度經費</button>{isAdmin&&<button className={page==="settings"?"active":""} onClick={openSettings}><Pencil size={18}/>選單／權限設定</button>}</nav><div className="side-bottom"><div className="role-chip"><ShieldCheck size={15}/>{role==="admin"?"管理者":role==="staff"?"承辦人":"查詢者"}</div><div className="user-email">{user.email}</div><button className="logout" onClick={()=>signOut(auth)}><LogOut size={17}/>登出</button></div></aside>
    <main className="main"><header className={`topbar page-${page}`}><div><p className="eyebrow">RESOURCE ROOM / EXPENSES</p><h1>{page==="dashboard"?"總覽儀表板":page==="purchases"?"雜支紀錄":page==="teachingMaterials"?"教材耗材紀錄":page==="settings"?"選單設定":"年度經費管理"}</h1></div><div className="top-actions"><select value={year} onChange={e=>setYear(e.target.value)}>{yearOptions.map(y=><option key={y}>{y}</option>)}</select>{canEdit&&(page==="purchases"||page==="teachingMaterials")&&<button className="primary" onClick={openNew}><Plus size={17}/>新增{categoryTitle}採購</button>}</div></header>
      {error&&<div className="alert">{error}<button onClick={()=>setError("")}><X size={16}/></button></div>}
      {profile && !profile.role && <div className="alert">尚未設定使用者角色，目前以查詢者權限登入。請管理者在 Firestore 的 users/{user.uid} 文件設定 role。</div>}
      {page==="dashboard"&&<><section className="stats">{dashboardSummary.map(summary=><Fragment key={summary.category}><div className="stat-card"><span>{summary.label}－年度採購金額</span><strong>{money(summary.spent)}</strong><small>{year} 年已登錄發票金額</small></div><div className="stat-card"><span>{summary.label}－採購筆數</span><strong>{summary.count} 筆</strong><small>依發票日期統計</small></div><div className="stat-card"><span>{summary.label}－核定經費</span><strong>{money(summary.approved)}</strong><small>補助款及配合款合計</small></div><div className="stat-card"><span>{summary.label}－剩餘經費</span><strong>{money(summary.remaining)}</strong><small>核定經費扣除採購金額</small></div></Fragment>)}</section></>}
      {(page==="purchases"||page==="teachingMaterials")&&<section className="panel"><div className="panel-heading"><div><h2>{categoryTitle}採購紀錄明細</h2><p>依表格欄位登錄用品、照片、用途及擺放地點</p></div><div className="table-tools"><div className="search"><Search size={16}/><input placeholder="搜尋用品、發票、地點…" value={search} onChange={e=>setSearch(e.target.value)}/></div>{isAdmin&&page==="purchases"&&<button className="primary" onClick={moveSelectedToTeachingMaterials} disabled={busy||!selectedMoveIds.some(id=>filtered.some(x=>x.id===id))}>移動至教材耗材</button>}{isAdmin&&page==="teachingMaterials"&&<button className="primary" onClick={moveSelectedToExpenses} disabled={busy||!selectedMoveIds.some(id=>filtered.some(x=>x.id===id))}>移動至雜支</button>}<button className="secondary" onClick={downloadSelectedWord} disabled={!selectedIds.some(id=>filtered.some(x=>x.id===id))}><FileDown size={16}/>合併下載 Word（{selectedIds.filter(id=>filtered.some(x=>x.id===id)).length}）</button></div></div><PurchaseTable items={filtered} onEdit={openEdit} onDelete={removeItem} onWord={downloadWord} canEdit={canEdit} isAdmin={isAdmin} selectedIds={selectedIds} onToggleSelected={toggleSelected} allSelected={filtered.length>0&&filtered.every(x=>selectedIds.includes(x.id))} onToggleAll={toggleAllSelected} selectionEnabled moveSelectionEnabled={isAdmin&&(page==="purchases"||page==="teachingMaterials")} moveSelectedIds={selectedMoveIds} onToggleMoveSelected={toggleMoveSelected} allMoveSelected={filtered.length>0&&filtered.every(x=>selectedMoveIds.includes(x.id))} onToggleAllMoveSelected={toggleAllMoveSelected}/></section>}
      {page==="settings"&&isAdmin&&<section className="panel settings-panel"><div className="panel-heading"><div><h2>採購紀錄選單設定</h2><p>請將每個選項分行輸入，儲存後會套用於新增及編輯紀錄。</p></div></div><div className="settings-grid"><label>採購人名單<textarea rows="8" value={buyerDraft} onChange={e=>setBuyerDraft(e.target.value)} placeholder={"例如：\n王小明\n陳小華"}/><small>每行一位採購人</small></label><label>存放／使用地點名單<textarea rows="8" value={locationDraft} onChange={e=>setLocationDraft(e.target.value)} placeholder={"例如：\n資源教室辦公室\n資源教室諮商室\n活動器材室"}/><small>每行一個地點</small></label></div><div className="settings-actions"><button className="primary" onClick={saveOptions}>儲存選單設定</button></div><div className="account-permissions"><div className="panel-heading"><div><h2>帳號權限管理</h2><p>已登入並建立使用者資料的帳號會列於此處，可調整其使用權限。</p></div></div><div className="table-wrap"><table><thead><tr><th>帳號電子郵件</th><th>使用者識別碼</th><th>目前權限</th><th>調整權限</th></tr></thead><tbody>{userAccounts.map(account=><tr key={account.id}><td><b>{account.email || "未提供電子郵件"}</b></td><td><small>{account.id}</small></td><td>{account.role==="admin"?"管理者":account.role==="staff"?"承辦人":"查詢者"}</td><td><select value={account.role || "viewer"} disabled={account.id===user.uid} onChange={e=>changeUserRole(account,e.target.value)}><option value="viewer">查詢者</option><option value="staff">承辦人</option><option value="admin">管理者</option></select>{account.id===user.uid&&<small>目前登入帳號</small>}</td></tr>)}</tbody></table>{userAccounts.length===0&&<div className="empty">目前尚無可管理的帳號資料</div>}</div><p className="permission-note">新註冊或首次登入的帳號預設為「查詢者」，管理者可再調整為承辦人或管理者。為避免失去系統管理權限，不能直接修改自己的角色。</p></div></section>}{page==="budget"&&<section className="panel budget-panel"><div className="panel-heading"><div><h2>{year} 年度經費</h2><p>依採購紀錄中的發票金額統計</p></div>{isAdmin&&<div className="table-tools"><input type="number" min="2000" max="2100" value={yearDraft} onChange={e=>setYearDraft(e.target.value)} placeholder="新增年度，例如 2031"/><button className="secondary" onClick={addYear}>新增年度</button></div>}</div><div className="year-manage"><h3>年度選單管理</h3><p>所有年度皆可編輯或移除。移除年度只會從年度選單中移除，不會刪除既有採購紀錄或經費資料。</p><div className="year-list">{yearOptions.map(y=><div className={yearEdit?.oldYear===y?"year-item editing":"year-item"} key={y}><div className="year-item-head"><b>{y} 年</b><div className="row-actions"><button type="button" title="編輯年度及核定經費" onClick={()=>startEditYear(y)}><Pencil size={15}/></button><button type="button" title="刪除年度" onClick={()=>deleteYear(y)}><Trash2 size={15}/></button></div></div>{yearEdit?.oldYear===y&&<div className="year-edit-grid"><label>年度<input type="number" min="2000" max="2100" value={yearEdit.year} onChange={e=>setYearEdit(v=>({...v,year:e.target.value}))}/></label><label>雜支－補助款核定經費<input type="number" min="0" value={yearEdit.expenseSubsidy} onChange={e=>setYearEdit(v=>({...v,expenseSubsidy:e.target.value}))}/></label><label>雜支－配合款核定經費<input type="number" min="0" value={yearEdit.expenseMatching} onChange={e=>setYearEdit(v=>({...v,expenseMatching:e.target.value}))}/></label><label>教材耗材－補助款核定經費<input type="number" min="0" value={yearEdit.teachingSubsidy} onChange={e=>setYearEdit(v=>({...v,teachingSubsidy:e.target.value}))}/></label><label>教材耗材－配合款核定經費<input type="number" min="0" value={yearEdit.teachingMatching} onChange={e=>setYearEdit(v=>({...v,teachingMatching:e.target.value}))}/></label><div className="year-edit-actions"><button type="button" className="primary" onClick={saveYearEdit}>儲存年度及經費</button><button type="button" className="secondary" onClick={()=>setYearEdit(null)}>取消</button></div></div>}</div>)}</div></div>{isAdmin&&<div className="budget-entry"><h3>年度經費項目設定</h3><div className="table-tools"><label>經費類別<select value={budgetCategory} onChange={e=>{setBudgetCategory(e.target.value);setBudgetInput("");}}><option value="expense">雜支</option><option value="teachingMaterials">教材耗材</option></select></label><label>經費項目<select value={budgetType} onChange={e=>{setBudgetType(e.target.value);setBudgetInput("");}}><option value="補助款">補助款</option><option value="配合款">配合款</option></select></label><label>核定金額<input type="number" min="0" value={budgetInput} onChange={e=>setBudgetInput(e.target.value)} placeholder={selectedBudget?String(selectedBudget.amount||0):"請輸入核定金額"}/></label><button className="primary" onClick={saveBudget} disabled={budgetInput===""||!Number.isFinite(Number(budgetInput))||Number(budgetInput)<0}>儲存經費項目</button></div></div>}<div className="budget-number"><span>核定經費</span><strong>{money(budget)}</strong></div><div className="progress"><i style={{width:Math.min(100,budget?total/budget*100:0)+"%"}}/></div><div className="budget-grid"><div><span>採購發票金額</span><b>{money(budgetSpent)}</b></div><div><span>採購筆數</span><b>{items.filter(x => (x.category || "expense") === budgetCategory && String(x.invoiceDate || x.purchaseDate || "").startsWith(year)).length} 筆</b></div><div><span>剩餘經費</span><b>{money(Number(budget)-budgetSpent)}</b></div></div>{yearBudgets.length>0&&<div className="budget-grid">{yearBudgets.map(x=><div key={x.id}><span>{budgetCategory==="expense"?"雜支":"教材耗材"}－{x.fundType||"補助款"}</span><b>{money(x.amount||0)}</b></div>)}</div>}</section>}
    </main>
    {formOpen&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setFormOpen(false)}}><form className="modal purchase-modal" onSubmit={savePurchase}><div className="modal-head"><div><p className="eyebrow">PURCHASE RECORD</p><h2>{editing?"編輯"+(editing.category==="teachingMaterials"?"教學耗材":"雜支")+"紀錄":"新增"+categoryTitle+"採購紀錄"}</h2></div><button type="button" className="icon-button" onClick={()=>setFormOpen(false)}><X/></button></div>
      <div className="form-grid purchase-fields">
        <label>採購人<select required value={form.buyer} onChange={e=>setForm({...form,buyer:e.target.value})}><option value="">請選擇採購人</option>{[...new Set([...buyerOptions,form.buyer].filter(Boolean))].map(v=><option key={v} value={v}>{v}</option>)}</select></label>
        <label>發票日期<input required type="date" value={form.invoiceDate} onChange={e=>setForm({...form,invoiceDate:e.target.value})}/></label>
        <label>發票金額<input required type="number" min="0" value={form.invoiceAmount} onChange={e=>setForm({...form,invoiceAmount:e.target.value})} placeholder="請輸入金額"/></label>
        <label>發票號碼<input value={form.invoiceNo} onChange={e=>setForm({...form,invoiceNo:e.target.value})} placeholder="請輸入發票號碼"/></label>
        <div className="wide line-items-heading"><h3>採購品項</h3><button type="button" className="secondary" onClick={addLine}><Plus size={16}/>新增品項</button></div>
        {form.lineItems.map((line,index)=><section className="line-item-card wide" key={index}><div className="line-item-title"><b>品項 {index+1}</b>{form.lineItems.length>1&&<button type="button" className="text-button" onClick={()=>removeLine(index)}>移除此品項</button>}</div>
          <label className="wide">用品名稱／規格<input required value={line.item} onChange={e=>updateLine(index,"item",e.target.value)} placeholder="請輸入用品名稱及規格"/></label>
          <label className="wide">用品照片</label>
          <div className="photo-upload wide" tabIndex="0" onPaste={e=>handlePaste(e,index)}>
            {line.photo?<img className="photo-preview" src={line.photo} alt={`品項${index+1}照片預覽`}/>:<div className="photo-placeholder"><ImagePlus size={30}/><b>點擊選取照片，或在此按 Ctrl+V 貼上</b><span>可貼上螢幕截圖或複製的圖片</span></div>}
            <div className="photo-actions"><button type="button" className="secondary" onClick={()=>fileInput.current?.[index]?.click()}><Upload size={16}/>選取檔案上傳</button><span><ClipboardPaste size={15}/> Ctrl+V 貼上圖片</span>{line.photo&&<button type="button" className="text-button" onClick={()=>updateLine(index,"photo","")}>移除照片</button>}</div>
            <input ref={el=>{if(!fileInput.current)fileInput.current=[];fileInput.current[index]=el;}} type="file" accept="image/*" hidden onChange={e=>{if(e.target.files?.[0])receivePhoto(e.target.files[0],index);}}/>
          </div>
          <label className="wide">用途說明<textarea required rows="3" value={line.purpose} onChange={e=>updateLine(index,"purpose",e.target.value)} placeholder="請說明此品項用途"/></label>
          <label className="wide">擺放（使用）地點<select required value={line.location} onChange={e=>updateLine(index,"location",e.target.value)}><option value="">請選擇存放／使用地點</option>{[...new Set([...locationOptions,line.location].filter(Boolean))].map(v=><option key={v} value={v}>{v}</option>)}</select></label>
        </section>)}
      </div>
      <p className="photo-note">每個品項可分別上傳照片；照片會自動壓縮後儲存於採購紀錄中，本系統不使用 Firebase Storage；若品項較多，請留意整張發票照片總容量。</p>
      <div className="modal-foot"><button type="button" className="secondary" onClick={()=>setFormOpen(false)}>取消</button><button className="primary" disabled={busy}>{busy?"儲存中…":"儲存紀錄"}</button></div>
    </form></div>}
  </div>;
}

function PurchaseTable({items,onEdit,onDelete,canEdit,isAdmin,onWord,selectedIds=[],onToggleSelected=()=>{},allSelected=false,onToggleAll=()=>{},selectionEnabled=false,moveSelectionEnabled=false,moveSelectedIds=[],onToggleMoveSelected=()=>{},allMoveSelected=false,onToggleAllMoveSelected=()=>{}}) {
  if (!items.length) return <div className="empty">目前沒有採購紀錄，新增第一筆資料吧。</div>;
  return <div className="table-wrap"><table><thead><tr>{selectionEnabled&&<th><input aria-label="全選合併紀錄" type="checkbox" checked={allSelected} onChange={e=>onToggleAll(e.target.checked)}/> 合併</th>}{moveSelectionEnabled&&<th><input aria-label="全選移動項目" type="checkbox" checked={allMoveSelected} onChange={e=>onToggleAllMoveSelected(e.target.checked)}/> 移動</th>}<th>採購人</th><th>發票日期</th><th>發票金額</th><th>發票號碼</th><th>品項明細（名稱／照片／用途／地點）</th><th>操作</th></tr></thead><tbody>{items.map(x=><tr key={x.id}>{selectionEnabled&&<td><input aria-label={"選取發票 "+(x.invoiceNo||x.invoiceDate||"紀錄")} type="checkbox" checked={selectedIds.includes(x.id)} onChange={()=>onToggleSelected(x.id)}/></td>}{moveSelectionEnabled&&<td><input aria-label={"勾選移動發票 "+(x.invoiceNo||x.invoiceDate||"紀錄")} type="checkbox" checked={moveSelectedIds.includes(x.id)} onChange={()=>onToggleMoveSelected(x.id)}/></td>}<td>{x.buyer||"—"}</td><td>{x.invoiceDate||"—"}</td><td className="amount">{money(x.invoiceAmount)}</td><td>{x.invoiceNo||"—"}</td><td><div className="invoice-lines">{getLines(x).map((v,i)=><div className="invoice-line" key={i}><b>{i+1}. {v.item||"—"}</b>{v.photo&&<img className="table-photo" src={v.photo} alt="用品照片"/>}<span>{v.purpose||"—"}</span><small>地點：{v.location||"—"}</small></div>)}</div></td><td><div className="row-actions">{<button title="下載 Word" onClick={()=>onWord(x)}><FileDown size={15}/></button>}{canEdit&&<button title="編輯" onClick={()=>onEdit(x)}><Pencil size={15}/></button>}{isAdmin&&<button title="刪除" onClick={()=>onDelete(x)}><Trash2 size={15}/></button>}</div></td></tr>)}</tbody></table></div>;
}
