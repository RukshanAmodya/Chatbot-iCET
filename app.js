// Axora AI Assistant - Simple Frontend Logic
const WORKER_URL = "https://axora-chatbot-api.agency-digitra.workers.dev";
const STORAGE_KEY = "axora_chats";

let chats = [];
let activeChatId = null;
let searchMode = false;
let attachedImage = null;
let isSending = false;

// Run when page loads
window.addEventListener("DOMContentLoaded", () => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) chats = JSON.parse(saved);

    setGreeting();
    renderHistory();

    // Send message on Enter key
    document.getElementById("chat-input").addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSendMessage();
        }
    });

    // Filter sidebar history on search
    document.getElementById("sidebar-search").addEventListener("input", (e) => {
        renderHistory(e.target.value);
    });
});

function setGreeting() {
    const hour = new Date().getHours();
    let text = "Good Evening";
    if (hour < 12) text = "Good Morning";
    else if (hour < 17) text = "Good Afternoon";
    document.getElementById("greeting-title").textContent = `${text}, Rukshan Amodya.`;
}

function saveChats() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
}

// Render chat list in sidebar
function renderHistory(filter = "") {
    const container = document.getElementById("sidebar-history-container");
    const filtered = chats.filter(c => c.title.toLowerCase().includes(filter.toLowerCase()));

    if (filtered.length === 0) {
        container.innerHTML = `<p class="text-[11px] text-gray-500 px-3 py-4 text-center">No conversations yet</p>`;
        return;
    }

    container.innerHTML = filtered.map(chat => {
        const activeClass = chat.id === activeChatId ? "bg-white/[0.08] text-white" : "text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]";
        return `
            <div onclick="openSession('${chat.id}')" class="group flex items-center justify-between rounded-lg px-2.5 py-1.5 cursor-pointer transition ${activeClass}">
                <span class="text-[11.5px] truncate pr-2">${escapeHtml(chat.title)}</span>
                <button onclick="deleteSession(event, '${chat.id}')" class="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-red-400">
                    <i class="ph ph-x text-xs"></i>
                </button>
            </div>
        `;
    }).join("");
}

function startNewChat() {
    activeChatId = null;
    document.getElementById("hero-greeting").classList.remove("hidden");
    document.getElementById("feature-cards-row").classList.remove("hidden");
    const wrapper = document.getElementById("chat-messages-wrapper");
    wrapper.classList.add("hidden");
    wrapper.innerHTML = "";
    document.getElementById("chat-input").value = "";
    removeAttachment();
    renderHistory();
    toggleMobileSidebar(false);
}

function openSession(id) {
    const chat = chats.find(c => c.id === id);
    if (!chat) return;

    activeChatId = id;
    document.getElementById("hero-greeting").classList.add("hidden");
    document.getElementById("feature-cards-row").classList.add("hidden");
    const wrapper = document.getElementById("chat-messages-wrapper");
    wrapper.classList.remove("hidden");
    wrapper.classList.add("flex");

    renderMessages(chat.messages);
    renderHistory();
    toggleMobileSidebar(false);
}

function deleteSession(e, id) {
    e.stopPropagation();
    chats = chats.filter(c => c.id !== id);
    saveChats();
    if (activeChatId === id) startNewChat();
    else renderHistory();
    showToast("Conversation removed");
}

// Render messages in chat area
function renderMessages(messages) {
    const wrapper = document.getElementById("chat-messages-wrapper");
    wrapper.innerHTML = messages.map((msg, index) => {
        if (msg.role === "user") {
            return `
                <div class="flex justify-end">
                    <div class="max-w-[80%] bg-[#1B1E2B] border border-white/[0.08] text-gray-100 rounded-2xl px-4 py-3 text-xs sm:text-[13.5px]">
                        ${msg.image ? `<img src="${msg.image}" class="max-h-48 rounded-xl mb-2" />` : ""}
                        <div>${escapeHtml(msg.text)}</div>
                    </div>
                </div>
            `;
        }

        const htmlText = typeof marked !== "undefined" ? marked.parse(msg.text) : escapeHtml(msg.text);
        return `
            <div class="flex items-start gap-3.5">
                <div class="w-7 h-7 rounded-full shrink-0 mt-0.5 p-[1px] bg-gradient-to-tr from-indigo-500 via-purple-400 to-amber-200">
                    <div class="w-full h-full rounded-full orb-inner"></div>
                </div>
                <div class="flex-1 min-w-0 glass-panel rounded-2xl px-4 py-3.5 text-xs sm:text-[13.5px] text-gray-200">
                    <div class="prose-ai break-words">${htmlText}</div>
                    <button onclick="copyMessageText(${index})" class="mt-2 text-gray-500 hover:text-gray-200 flex items-center gap-1 text-[11px]">
                        <i class="ph ph-copy"></i> Copy
                    </button>
                </div>
            </div>
        `;
    }).join("");
    wrapper.scrollTop = wrapper.scrollHeight;
}

// Send message to Cloudflare Worker -> Gemini API
async function handleSendMessage() {
    if (isSending) return;
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text && !attachedImage) return;

    isSending = true;
    input.value = "";

    // Create new chat if needed
    let chat = chats.find(c => c.id === activeChatId);
    if (!chat) {
        chat = {
            id: "chat-" + Date.now(),
            title: (text || "Image").slice(0, 32),
            messages: []
        };
        chats.unshift(chat);
        activeChatId = chat.id;
    }

    // Show chat area
    document.getElementById("hero-greeting").classList.add("hidden");
    document.getElementById("feature-cards-row").classList.add("hidden");
    const wrapper = document.getElementById("chat-messages-wrapper");
    wrapper.classList.remove("hidden");
    wrapper.classList.add("flex");

    // Add user message
    const currentImg = attachedImage;
    chat.messages.push({
        role: "user",
        text: text || "Analyze this image",
        image: currentImg ? `data:${currentImg.mimeType};base64,${currentImg.base64}` : null
    });

    removeAttachment();
    saveChats();
    renderHistory();
    renderMessages(chat.messages);

    // Show loading indicator
    wrapper.innerHTML += `<div id="ai-loading" class="text-xs text-gray-400 px-2">Axora is thinking...</div>`;
    wrapper.scrollTop = wrapper.scrollHeight;

    try {
        // Prepare payload for Gemini
        const contents = chat.messages.slice(-6).map((m, i, arr) => {
            const parts = [{ text: m.text }];
            if (i === arr.length - 1 && currentImg) {
                parts.push({ inlineData: { mimeType: currentImg.mimeType, data: currentImg.base64 } });
            }
            return { role: m.role === "user" ? "user" : "model", parts };
        });

        const payload = { contents };
        if (searchMode) payload.tools = [{ google_search: {} }];

        const res = await fetch(WORKER_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || "No response received.";

        chat.messages.push({ role: "model", text: reply });
        saveChats();
        renderMessages(chat.messages);
    } catch (err) {
        chat.messages.push({ role: "model", text: "Error connecting to AI. Please try again." });
        renderMessages(chat.messages);
    } finally {
        isSending = false;
    }
}

function quickPrompt(text) {
    document.getElementById("chat-input").value = text;
    handleSendMessage();
}

function toggleSearchMode() {
    searchMode = !searchMode;
    document.getElementById("btn-mode-search").classList.toggle("active-mode", searchMode);
    showToast(searchMode ? "Web search enabled" : "Web search disabled");
}

function handleFileSelect(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        attachedImage = {
            mimeType: file.type || "image/png",
            base64: reader.result.split(",")[1]
        };
        document.getElementById("attachment-preview-img").src = reader.result;
        document.getElementById("attachment-name").textContent = file.name;
        document.getElementById("attachment-preview-bar").classList.remove("hidden");
        document.getElementById("attachment-preview-bar").classList.add("flex");
    };
    reader.readAsDataURL(file);
}

function removeAttachment() {
    attachedImage = null;
    document.getElementById("file-upload").value = "";
    document.getElementById("attachment-preview-bar").classList.add("hidden");
    document.getElementById("attachment-preview-bar").classList.remove("flex");
}

function toggleMobileSidebar(open) {
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    sidebar.classList.toggle("-translate-x-full", !open);
    backdrop.classList.toggle("hidden", !open);
}

function copyMessageText(index) {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat || !chat.messages[index]) return;
    navigator.clipboard.writeText(chat.messages[index].text);
    showToast("Copied to clipboard");
}

function showToast(text) {
    const toast = document.getElementById("toast");
    document.getElementById("toast-text").textContent = text;
    toast.classList.remove("translate-x-full", "opacity-0");
    setTimeout(() => toast.classList.add("translate-x-full", "opacity-0"), 2500);
}

function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
