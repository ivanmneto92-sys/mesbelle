import { useState } from "react";
import { Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const CATEGORIAS: Array<{ id: string; icone: string; titulo: string; emojis: string }> = [
  { id: "rostos", icone: "😀", titulo: "Rostos", emojis: "😀 😃 😄 😁 😆 😅 😂 🤣 🥲 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤗 🤭 🤔 🤐 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 😌 😔 😪 😴 😷 🤒 🤕 🥵 🥶 🥴 😵 🤯 🥳 😎 🤓 🧐 😕 😟 🙁 ☹️ 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬" },
  { id: "gestos", icone: "👍", titulo: "Gestos", emojis: "👍 👎 👌 🤌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤝 🙏 👏 🙌 👐 🤲 💪 ✍️ 💅 🤳" },
  { id: "amor", icone: "💛", titulo: "Corações", emojis: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ 😍 🥰 😘 💋 💍 💐 🌹 🌷 🌸 🌺" },
  { id: "festa", icone: "👗", titulo: "Noiva e festa", emojis: "👰 🤵 👰‍♀️ 💍 👗 👠 👑 💎 💄 💐 🌹 🥂 🍾 🎉 🎊 🎈 🎁 ✨ 🌟 ⭐ 💫 🕊️ 🤍 💒 🎀 🪞 👜 📸 🎂 🍰" },
  { id: "simbolos", icone: "✅", titulo: "Símbolos", emojis: "✅ ☑️ ✔️ ❌ ❎ ⚠️ ❗ ❓ ‼️ ⁉️ 💯 🔥 ⚡ 💥 💬 💭 🗓️ 📅 ⏰ 🕐 📍 📞 📱 💻 📧 🔗 💰 💳 🛍️ 🏷️ 📝 📌 📎 🔔 ➡️ ⬅️ ⬆️ ⬇️" },
];

/** Seletor de emojis (sem dependência externa): escolhe uma categoria e clica para inserir no texto. */
export function EmojiPicker({ onEscolher, disabled }: { onEscolher: (emoji: string) => void; disabled?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [cat, setCat] = useState(CATEGORIAS[0].id);
  const atual = CATEGORIAS.find((c) => c.id === cat) ?? CATEGORIAS[0];
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" disabled={disabled} aria-label="Inserir emoji">
          <Smile className="h-5 w-5 text-[#54656F]" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-80 p-0">
        <div className="flex border-b">
          {CATEGORIAS.map((c) => (
            <button key={c.id} type="button" title={c.titulo} onClick={() => setCat(c.id)}
              className={`flex-1 py-2 text-lg ${c.id === cat ? "border-b-2 border-[#00A884]" : "opacity-60 hover:opacity-100"}`}>
              {c.icone}
            </button>
          ))}
        </div>
        <div className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto p-2">
          {atual.emojis.split(" ").map((e, i) => (
            <button key={`${e}${i}`} type="button" onClick={() => onEscolher(e)}
              className="rounded p-1 text-xl hover:bg-muted" aria-label={`Emoji ${e}`}>
              {e}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
