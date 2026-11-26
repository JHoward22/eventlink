// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import React, { useState, useEffect, useRef } from 'react';
import { Send } from 'lucide-react';
import { Conversation, Message } from '../types';
import { hapticFeedback } from './MobileShell';

export function StaffChat({
  conversation,
  messages,
  onSendMessage
}: {
  conversation: Conversation;
  messages: Message[];
  onSendMessage: (text: string) => void;
}) {
  const [inputText, setInputText] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = () => {
    if (!inputText.trim()) return;
    onSendMessage(inputText.trim());
    setInputText('');
    hapticFeedback('light');
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col h-full bg-[#0B0C10]">
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4 no-scrollbar">
        <div className="text-center py-2">
          <span className="text-[11px] text-[#676C7A] font-medium">
            {conversation.name} · Crew Channel
          </span>
        </div>
        {messages.map((msg) => {
          const isMe = msg.senderRole === 'promoter';
          return (
            <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
              <div className="flex items-center gap-2 mb-1 px-1 text-[11px] text-[#676C7A]">
                <span className="font-semibold text-[#8C92A0]">{msg.senderName}</span>
                <span>·</span>
                <span className="tabular-nums">{msg.timestamp}</span>
              </div>
              <div
                className={`max-w-[85%] px-4 py-3 rounded-2xl text-[14px] leading-relaxed ${
                  isMe
                    ? 'bg-[#232734] text-[#F0F1F5] border border-white/[0.1] font-medium rounded-tr-sm'
                    : 'bg-[#13151B] text-[#F0F1F5] border border-white/[0.07] rounded-tl-sm'
                }`}
              >
                {msg.text}
              </div>
            </div>
          );
        })}
      </div>

      <div className="p-4 bg-[#0B0C10] border-t border-white/[0.07]">
        <div className="flex items-center gap-2 bg-[#13151B] rounded-xl p-1.5 pl-4 border border-white/[0.09]">
          <input
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSend();
            }}
            placeholder={`Message ${conversation.name}...`}
            className="flex-1 bg-transparent border-none outline-none text-[14px] text-[#F0F1F5] placeholder:text-[#676C7A] py-2"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!inputText.trim()}
            aria-label="Send message"
            className="min-w-[44px] min-h-[44px] rounded-lg bg-[#F5A524] text-[#0B0C10] flex items-center justify-center disabled:opacity-30 active:scale-95 transition-transform"
          >
            <Send size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
