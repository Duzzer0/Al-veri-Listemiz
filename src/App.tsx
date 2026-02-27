import { useState, useEffect, FormEvent } from 'react';
import { supabase } from './lib/supabase';
import { Plus, Trash2, Check, LogOut, AlertCircle, Sun, Moon, Mic, ShoppingBag, Tag } from 'lucide-react';
import { cn } from './lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { Toaster, toast } from 'sonner';

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

type Item = {
  id: string;
  created_at: string;
  name: string;
  is_completed: boolean;
  list_id: string;
  category?: string;
  quantity?: string;
};

const CATEGORIES = ['Market', 'Pazar', 'İnternet', 'Diğer'];

export default function App() {
  const [listId, setListId] = useState<string | null>(() => localStorage.getItem('listId'));
  const [items, setItems] = useState<Item[]>([]);
  const [newItemName, setNewItemName] = useState('');
  const [newQuantity, setNewQuantity] = useState('');
  const [newCategory, setNewCategory] = useState('Market');
  const [isLoading, setIsLoading] = useState(false);
  
  const [isDark, setIsDark] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('darkMode') === 'true' || 
        (!localStorage.getItem('darkMode') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
    return false;
  });

  const [isListening, setIsListening] = useState(false);

  const isSupabaseConfigured = !!supabase;

  useEffect(() => {
    const root = window.document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('darkMode', 'true');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('darkMode', 'false');
    }
  }, [isDark]);

  useEffect(() => {
    if (listId) {
      localStorage.setItem('listId', listId);
      if (isSupabaseConfigured) {
        fetchItems();
        const channel = setupRealtimeSubscription();
        return () => {
          if (channel) supabase.removeChannel(channel);
        };
      }
    } else {
      localStorage.removeItem('listId');
      setItems([]);
    }
  }, [listId]);

  const fetchItems = async () => {
    if (!supabase || !listId) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('items')
        .select('*')
        .eq('list_id', listId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setItems(data || []);
    } catch (err: any) {
      console.error('Error fetching items:', err);
      toast.error(err.message || 'Listeyi yüklerken bir hata oluştu.');
    } finally {
      setIsLoading(false);
    }
  };

  const setupRealtimeSubscription = () => {
    if (!supabase || !listId) return;

    const channel = supabase
      .channel(`public:items:list_id=eq.${listId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'items',
          filter: `list_id=eq.${listId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setItems((prev) => {
              if (prev.some(i => i.id === payload.new.id)) return prev;
              return [payload.new as Item, ...prev];
            });
          } else if (payload.eventType === 'UPDATE') {
            setItems((prev) =>
              prev.map((item) => (item.id === payload.new.id ? (payload.new as Item) : item))
            );
          } else if (payload.eventType === 'DELETE') {
            setItems((prev) => prev.filter((item) => item.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    return channel;
  };

  const handleLogin = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const id = formData.get('listId') as string;
    if (id && id.trim()) {
      setListId(id.trim().toLowerCase());
    }
  };

  const handleLogout = () => {
    setListId(null);
  };

  const toggleListen = () => {
    if (isListening) {
      setIsListening(false);
      return;
    }
    
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error('Tarayıcınız sesli girişi desteklemiyor.');
      return;
    }
    
    const recognition = new SpeechRecognition();
    recognition.lang = 'tr-TR';
    recognition.continuous = false;
    recognition.interimResults = false;
    
    recognition.onstart = () => {
      setIsListening(true);
      toast.info('Dinleniyor...', { duration: 2000 });
    };
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setNewItemName((prev) => prev ? `${prev} ${transcript}` : transcript);
      toast.success('Ses algılandı');
    };
    recognition.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      setIsListening(false);
      toast.error('Ses anlaşılamadı veya mikrofon izni verilmedi.');
    };
    recognition.onend = () => setIsListening(false);
    
    recognition.start();
  };

  const addItem = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!newItemName.trim() || !listId || !supabase) return;

    const name = newItemName.trim();
    const quantity = newQuantity.trim();
    const category = newCategory;
    
    setNewItemName('');
    setNewQuantity('');

    try {
      const payload: any = {
        name,
        list_id: listId,
        is_completed: false,
      };
      
      const { error } = await supabase.from('items').insert([
        { ...payload, quantity: quantity || null, category: category || null }
      ]);

      if (error) {
        if (error.code === '42703' || error.message?.includes('column')) {
          const { error: fallbackError } = await supabase.from('items').insert([payload]);
          if (fallbackError) throw fallbackError;
          toast.success('Ürün eklendi (Kategori/Miktar sütunları eksik)');
        } else {
          throw error;
        }
      } else {
        toast.success('Ürün eklendi');
      }
    } catch (err: any) {
      console.error('Error adding item:', err);
      toast.error('Ürün eklenirken bir hata oluştu.');
    }
  };

  const toggleItem = async (item: Item) => {
    if (!supabase) return;

    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, is_completed: !i.is_completed } : i))
    );

    try {
      const { error } = await supabase
        .from('items')
        .update({ is_completed: !item.is_completed })
        .eq('id', item.id);

      if (error) throw error;
    } catch (err: any) {
      console.error('Error toggling item:', err);
      toast.error('Durum güncellenemedi.');
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, is_completed: item.is_completed } : i))
      );
    }
  };

  const deleteItem = async (id: string) => {
    if (!supabase) return;

    const itemToDelete = items.find((i) => i.id === id);
    setItems((prev) => prev.filter((i) => i.id !== id));

    try {
      const { error } = await supabase.from('items').delete().eq('id', id);
      if (error) throw error;
      toast.success('Ürün silindi');
    } catch (err: any) {
      console.error('Error deleting item:', err);
      toast.error('Ürün silinemedi.');
      if (itemToDelete) {
        setItems((prev) => {
          const newItems = [...prev, itemToDelete];
          return newItems.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        });
      }
    }
  };

  const clearCompleted = async () => {
    if (!supabase || !listId) return;

    const completedItems = items.filter((i) => i.is_completed);
    if (completedItems.length === 0) return;

    setItems((prev) => prev.filter((i) => !i.is_completed));

    try {
      const { error } = await supabase
        .from('items')
        .delete()
        .eq('list_id', listId)
        .eq('is_completed', true);

      if (error) throw error;
      toast.success('Tamamlananlar temizlendi');
    } catch (err: any) {
      console.error('Error clearing completed items:', err);
      toast.error('Temizleme işlemi başarısız oldu.');
      fetchItems();
    }
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900 flex items-center justify-center p-4 transition-colors duration-300">
        <div className="bg-gray-50 dark:bg-gray-800 p-8 rounded-3xl shadow-sm max-w-md w-full text-center">
          <AlertCircle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100 mb-2">Kurulum Gerekli</h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            Uygulamayı kullanabilmek için Supabase bağlantısını yapılandırmanız gerekiyor.
          </p>
          <div className="text-left bg-white dark:bg-gray-900 p-4 rounded-xl text-sm text-gray-700 dark:text-gray-300 space-y-2 border border-gray-100 dark:border-gray-700">
            <p>1. <a href="https://supabase.com" target="_blank" rel="noreferrer" className="text-blue-500 hover:underline">Supabase</a> üzerinde yeni bir proje oluşturun.</p>
            <p>2. SQL Editöründe şu tabloyu oluşturun:</p>
            <pre className="bg-gray-900 text-gray-200 p-3 rounded-lg overflow-x-auto text-xs mt-2 mb-4">
{`create table items (
  id uuid default gen_random_uuid() primary key,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  name text not null,
  is_completed boolean default false not null,
  list_id text not null,
  category text,
  quantity text
);

-- Enable Realtime
alter publication supabase_realtime add table items;`}
            </pre>
            <p>3. Proje ayarlarından API URL ve Anon Key'i alıp <code>.env</code> dosyasına ekleyin.</p>
          </div>
        </div>
      </div>
    );
  }

  if (!listId) {
    return (
      <div className="min-h-screen bg-white dark:bg-gray-900 flex items-center justify-center p-4 transition-colors duration-300">
        <div className="bg-gray-50 dark:bg-gray-800 p-8 rounded-3xl shadow-sm max-w-md w-full">
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/30 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <ShoppingBag className="w-8 h-8 text-blue-500 dark:text-blue-400" />
            </div>
            <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Ortak Liste</h1>
            <p className="text-gray-500 dark:text-gray-400 mt-2">Eşinizle veya ailenizle ortak kullanabileceğiniz minimalist alışveriş listesi.</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="listId" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Liste ID
              </label>
              <input
                type="text"
                id="listId"
                name="listId"
                placeholder="Örn: bizim-ev-123"
                required
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-gray-900 border-none shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all text-gray-900 dark:text-gray-100"
              />
            </div>
            <button
              type="submit"
              className="w-full bg-blue-500 text-white font-medium py-3 rounded-xl hover:bg-blue-600 transition-colors active:scale-[0.98]"
            >
              Listeye Gir
            </button>
          </form>
        </div>
      </div>
    );
  }

  const completedCount = items.filter((i) => i.is_completed).length;

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 font-sans transition-colors duration-300">
      <Toaster position="top-center" theme={isDark ? 'dark' : 'light'} />
      
      <header className="bg-white/80 dark:bg-gray-900/80 backdrop-blur-md sticky top-0 z-10 border-b border-gray-100 dark:border-gray-800 px-4 py-4 transition-colors duration-300">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-50 dark:bg-blue-900/30 rounded-xl flex items-center justify-center text-blue-500 dark:text-blue-400">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Ortak Liste</h1>
              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">ID: {listId}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsDark(!isDark)}
              className="p-2 text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition-colors"
              aria-label="Tema Değiştir"
            >
              {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              onClick={handleLogout}
              className="p-2 text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition-colors"
              aria-label="Çıkış Yap"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto p-4 flex flex-col">
        <form onSubmit={addItem} className="mb-6 space-y-3 shrink-0">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <input
                type="text"
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder={isListening ? "Dinleniyor..." : "Ne alınacak?"}
                className={cn(
                  "w-full pl-5 pr-14 py-4 rounded-2xl bg-gray-50 dark:bg-gray-800 border-none shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all text-lg",
                  isListening && "ring-2 ring-red-400 dark:ring-red-500 bg-red-50 dark:bg-red-900/20"
                )}
              />
              <div className="absolute right-2 top-2 bottom-2 flex items-center">
                <button
                  type="button"
                  onClick={toggleListen}
                  className={cn(
                    "aspect-square h-full flex items-center justify-center rounded-xl transition-colors",
                    isListening 
                      ? "text-red-500 bg-red-100 dark:bg-red-500/20 animate-pulse" 
                      : "text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700"
                  )}
                >
                  <Mic className="w-5 h-5" />
                </button>
              </div>
            </div>
            
            <div className="flex gap-3">
              <input
                type="text"
                value={newQuantity}
                onChange={(e) => setNewQuantity(e.target.value)}
                placeholder="Miktar (örn: 2 kg)"
                className="flex-1 sm:w-32 px-4 py-4 rounded-2xl bg-gray-50 dark:bg-gray-800 border-none shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all text-base"
              />
              <button
                type="submit"
                disabled={!newItemName.trim()}
                className="aspect-square h-full flex items-center justify-center bg-blue-500 text-white rounded-2xl hover:bg-blue-600 disabled:opacity-50 disabled:hover:bg-blue-500 transition-colors shadow-sm"
              >
                <Plus className="w-6 h-6" />
              </button>
            </div>
          </div>
          
          <div className="w-full overflow-x-auto pb-2 scrollbar-hide -mx-4 px-4 sm:mx-0 sm:px-0">
            <div className="flex gap-2 w-max">
              {CATEGORIES.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setNewCategory(cat)}
                  className={cn(
                    "px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-colors",
                    newCategory === cat
                      ? "bg-gray-800 text-white dark:bg-gray-100 dark:text-gray-900 shadow-sm"
                      : "bg-gray-50 text-gray-600 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </form>

        <div className="flex-1 flex flex-col">
          {isLoading && items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-400 py-12">
              <div className="animate-pulse flex flex-col items-center">
                <div className="w-12 h-12 bg-gray-100 dark:bg-gray-800 rounded-full mb-4"></div>
                <div className="h-4 bg-gray-100 dark:bg-gray-800 rounded w-24"></div>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
              <div className="w-24 h-24 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center mx-auto mb-6">
                <ShoppingBag className="w-12 h-12 text-blue-500 dark:text-blue-400" />
              </div>
              <h3 className="text-xl font-semibold text-gray-800 dark:text-gray-200 mb-2">Liste şu an boş, harika!</h3>
              <p className="text-gray-500 dark:text-gray-400">Alınacak bir şeyler ekleyerek başlayın.</p>
            </div>
          ) : (
            <div className="space-y-3 pb-24">
              <AnimatePresence mode="popLayout">
                {items.map((item) => (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: -20, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
                    className={cn(
                      "group relative flex items-center justify-between p-4 rounded-2xl transition-all duration-300",
                      item.is_completed 
                        ? "bg-gray-50/50 dark:bg-gray-800/30 opacity-60" 
                        : "bg-gray-50 dark:bg-gray-800 shadow-sm"
                    )}
                  >
                    <button
                      onClick={() => toggleItem(item)}
                      className="flex items-center flex-1 min-w-0 text-left pr-4"
                    >
                      <div className={cn(
                        "w-6 h-6 rounded-full border-2 flex items-center justify-center mr-4 shrink-0 transition-colors",
                        item.is_completed 
                          ? "bg-blue-500 border-blue-500 dark:bg-blue-500 dark:border-blue-500" 
                          : "border-gray-300 dark:border-gray-600"
                      )}>
                        {item.is_completed && <Check className="w-3.5 h-3.5 text-white" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className={cn(
                          "text-lg block truncate transition-all",
                          item.is_completed ? "line-through text-gray-400 dark:text-gray-500" : "text-gray-800 dark:text-gray-100"
                        )}>
                          {item.name}
                        </span>
                        {(item.quantity || item.category) && (
                          <div className="flex items-center gap-2 mt-1.5">
                            {item.category && (
                              <span className="inline-flex items-center text-xs font-medium text-gray-500 dark:text-gray-400 bg-gray-200/50 dark:bg-gray-700/50 px-2 py-0.5 rounded-md">
                                <Tag className="w-3 h-3 mr-1" />
                                {item.category}
                              </span>
                            )}
                            {item.quantity && (
                              <span className="text-xs font-medium text-gray-500 dark:text-gray-400 bg-gray-200/50 dark:bg-gray-700/50 px-2 py-0.5 rounded-md">
                                {item.quantity}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      onClick={() => deleteItem(item.id)}
                      className="p-3 text-gray-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 shrink-0"
                      aria-label="Sil"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>

        {completedCount > 0 && (
          <div className="fixed bottom-6 left-0 right-0 flex justify-center px-4 pointer-events-none z-20">
            <button
              onClick={clearCompleted}
              className="pointer-events-auto inline-flex items-center px-6 py-3 text-sm font-medium text-white bg-gray-900 dark:bg-gray-100 dark:text-gray-900 shadow-lg hover:shadow-xl rounded-full transition-all active:scale-95"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Tamamlananları Temizle ({completedCount})
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
