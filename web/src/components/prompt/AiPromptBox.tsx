import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ArrowUp,
  BrainCog,
  FolderCode,
  Globe,
  Mic,
  Paperclip,
  Square,
  StopCircle,
  X,
} from 'lucide-react';
import { ModelMenu, type ModelOption } from './ModelMenu';

export interface PromptAttachment {
  id: string;
  name: string;
  size: number;
  type: string;
  text?: string;
  dataUrl?: string;
}

export interface PromptFlags {
  search: boolean;
  think: boolean;
  canvas: boolean;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSend: (payload: { message: string; files: PromptAttachment[]; flags: PromptFlags }) => void;
  isLoading?: boolean;
  disabled?: boolean;
  placeholder?: string;
  models: ModelOption[];
  model: string;
  onModelChange: (id: string) => void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  boxRef?: RefObject<HTMLDivElement | null>;
  onTyping?: () => void;
  footer?: ReactNode;
}

const MAX_FILES = 4;
const MAX_TEXT_BYTES = 240_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function isImage(file: { type: string }) {
  return file.type.startsWith('image/');
}

export function AiPromptBox({
  value,
  onChange,
  onSend,
  isLoading = false,
  disabled = false,
  placeholder = 'Type your message here...',
  models,
  model,
  onModelChange,
  textareaRef,
  boxRef,
  onTyping,
  footer,
}: Props) {
  const [files, setFiles] = useState<PromptAttachment[]>([]);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recorded, setRecorded] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [showThink, setShowThink] = useState(false);
  const [showCanvas, setShowCanvas] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const field = textareaRef ?? innerRef;

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [value, field]);

  useEffect(() => {
    if (!isRecording) return;
    setRecorded(0);
    const timer = window.setInterval(() => setRecorded((t) => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const addFiles = async (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    const list = Array.from(incoming);
    const next: PromptAttachment[] = [];
    let rejected: string | null = null;

    for (const file of list) {
      if (files.length + next.length >= MAX_FILES) {
        rejected = `Up to ${MAX_FILES} files per message.`;
        break;
      }
      const id = `${Date.now()}-${file.name}-${Math.random().toString(36).slice(2, 6)}`;
      if (isImage(file)) {
        if (file.size > MAX_IMAGE_BYTES) {
          rejected = `${file.name} is larger than 10 MB.`;
          continue;
        }
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        next.push({ id, name: file.name, size: file.size, type: file.type, dataUrl });
      } else {
        if (file.size > MAX_TEXT_BYTES) {
          rejected = `${file.name} is larger than 240 KB.`;
          continue;
        }
        try {
          const text = await file.text();
          next.push({ id, name: file.name, size: file.size, type: file.type || 'text/plain', text });
        } catch {
          rejected = `${file.name} could not be read.`;
        }
      }
    }

    if (next.length) setFiles((prev) => [...prev, ...next]);
    setNotice(rejected);
  };

  const toggle = (which: 'search' | 'think' | 'canvas') => {
    if (which === 'search') {
      setShowSearch((v) => !v);
      setShowThink(false);
    } else if (which === 'think') {
      setShowThink((v) => !v);
      setShowSearch(false);
    } else {
      setShowCanvas((v) => !v);
    }
  };

  const hasContent = value.trim() !== '' || files.length > 0;

  const submit = () => {
    if (!hasContent || isLoading || disabled) return;
    let message = value;
    if (showSearch) message = `[Search: ${value}]`;
    else if (showThink) message = `[Think: ${value}]`;
    else if (showCanvas) message = `[Canvas: ${value}]`;
    onSend({ message, files, flags: { search: showSearch, think: showThink, canvas: showCanvas } });
    setFiles([]);
    setNotice(null);
  };

  return (
    <div className={`aipb ${dragging ? 'is-dragging' : ''} ${isRecording ? 'is-recording' : ''}`}>
      <div
        className="aipb-box"
        ref={boxRef}
        role="form"
        aria-label="Prompt input area"
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragging(false);
          void addFiles(e.dataTransfer.files);
        }}
      >
        {files.length > 0 && !isRecording && (
          <div className="aipb-files">
            {files.map((file) => (
              <div className="aipb-file" key={file.id}>
                {isImage(file) && file.dataUrl ? (
                  <button
                    type="button"
                    className="aipb-thumb"
                    onClick={() => setSelectedImage(file.dataUrl ?? null)}
                    aria-label={`Preview ${file.name}`}
                  >
                    <img src={file.dataUrl} alt={file.name} width={64} height={64} />
                  </button>
                ) : (
                  <span className="aipb-file-chip" title={file.name}>
                    <Paperclip size={11} />
                    <span>{file.name}</span>
                  </span>
                )}
                <button
                  type="button"
                  className="aipb-remove"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFiles((prev) => prev.filter((f) => f.id !== file.id))}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className={`aipb-field ${isRecording ? 'is-hidden' : ''}`}>
          <textarea
            ref={field}
            rows={1}
            value={value}
            disabled={disabled}
            aria-label="Enter message"
            placeholder={
              showSearch
                ? 'Search the web...'
                : showThink
                  ? 'Think deeply...'
                  : showCanvas
                    ? 'Create on canvas...'
                    : placeholder
            }
            onChange={(e) => {
              onChange(e.target.value);
              onTyping?.();
            }}
            onSelect={onTyping}
            onClick={onTyping}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
        </div>

        {isRecording && (
          <div className="aipb-recorder">
            <div className="aipb-rec-head">
              <span className="aipb-rec-dot" />
              <span className="aipb-rec-time">
                {String(Math.floor(recorded / 60)).padStart(2, '0')}:{String(recorded % 60).padStart(2, '0')}
              </span>
            </div>
            <div className="aipb-bars" aria-hidden="true">
              {Array.from({ length: 32 }).map((_, i) => (
                <span key={i} style={{ animationDelay: `${i * 0.05}s`, height: `${20 + ((i * 37) % 70)}%` }} />
              ))}
            </div>
          </div>
        )}

        <div className="aipb-actions">
          <div className={`aipb-left ${isRecording ? 'is-hidden' : ''}`}>
            <ModelMenu models={models} value={model} onChange={onModelChange} />

            <div className="aipb-divider" aria-hidden="true" />

            <button
              type="button"
              className="aipb-icon"
              title="Attach images or text files"
              aria-label="Attach files"
              onClick={() => uploadRef.current?.click()}
              disabled={isRecording}
            >
              <Paperclip size={20} />
            </button>
            <input
              ref={uploadRef}
              type="file"
              hidden
              multiple
              accept="image/*,.txt,.md,.json,.ts,.tsx,.js,.jsx,.py,.rs,.go,.css,.html,.yml,.yaml,.toml,.log,.sql,.csv"
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="aipb-divider" aria-hidden="true" />

            <button
              type="button"
              className={`aipb-toggle ${showSearch ? 'search on' : ''}`}
              onClick={() => toggle('search')}
              aria-pressed={showSearch}
              title="Search mode"
            >
              <span className="aipb-toggle-icon"><Globe size={16} /></span>
              <span className="aipb-toggle-label">Search</span>
            </button>

            <div className="aipb-divider" aria-hidden="true" />

            <button
              type="button"
              className={`aipb-toggle ${showThink ? 'think on' : ''}`}
              onClick={() => toggle('think')}
              aria-pressed={showThink}
              title="Think mode"
            >
              <span className="aipb-toggle-icon"><BrainCog size={16} /></span>
              <span className="aipb-toggle-label">Think</span>
            </button>

            <div className="aipb-divider" aria-hidden="true" />

            <button
              type="button"
              className={`aipb-toggle ${showCanvas ? 'canvas on' : ''}`}
              onClick={() => toggle('canvas')}
              aria-pressed={showCanvas}
              title="Canvas mode — lets the agent write files and run commands"
            >
              <span className="aipb-toggle-icon"><FolderCode size={16} /></span>
              <span className="aipb-toggle-label">Canvas</span>
            </button>

            {notice && <span className="aipb-notice">{notice}</span>}
          </div>

          <button
            type="button"
            className={`aipb-send ${hasContent ? 'ready' : ''} ${isRecording ? 'recording' : ''}`}
            aria-label={isRecording ? 'Stop recording' : hasContent ? 'Send message' : 'Voice message'}
            title={isRecording ? 'Stop recording' : hasContent ? 'Send message' : 'Voice message'}
            disabled={isLoading && !hasContent}
            onClick={() => {
              if (isRecording) {
                setIsRecording(false);
                setNotice('Voice capture is not wired to transcription yet.');
              } else if (hasContent) submit();
              else setIsRecording(true);
            }}
          >
            {isLoading ? (
              <Square size={16} className="aipb-square" />
            ) : isRecording ? (
              <StopCircle size={20} />
            ) : hasContent ? (
              <ArrowUp size={16} />
            ) : (
              <Mic size={20} />
            )}
          </button>
        </div>

        {footer && !isRecording && <div className="aipb-footer">{footer}</div>}
      </div>

      {selectedImage && (
        <div className="aipb-lightbox" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setSelectedImage(null)}>
          <div className="aipb-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="aipb-lightbox-close" aria-label="Close preview" onClick={() => setSelectedImage(null)}>
              <X size={18} />
            </button>
            <img src={selectedImage} alt="Full preview" />
          </div>
        </div>
      )}
    </div>
  );
}
