import React, { useState, useEffect, useRef } from 'react';
import { useSettings } from '../contexts/SettingsContext';

const css = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600&family=Outfit:wght@400;700;900&display=swap');

:root {
  --bg-color: #000000;
  --text-color: #ffffff;
  --text-muted: #a8a8a8;
  --accent-color: #d4af37;
  --accent-gradient: linear-gradient(135deg, #d4af37 0%, #f9e2af 50%, #b38728 100%);
  --glass-bg: rgba(255,255,255,0.02);
  --glass-border: rgba(212,175,55,0.15);
  --card-shadow: 0 20px 50px rgba(0,0,0,0.9);
  --accent-shadow: 0 10px 30px rgba(212,175,55,0.2);
  --font-main: 'Inter', sans-serif;
  --font-title: 'Outfit', sans-serif;
  --header-height: 90px;
}
.gm-wrap { font-family: var(--font-main); background: #000; color: #fff; min-height: 100vh; min-height: 100dvh; position:relative; overflow-x:hidden; -webkit-font-smoothing:antialiased; }

/* Preloader */
.gm-preloader { position:fixed; inset:0; background:#000; display:flex; align-items:center; justify-content:center; z-index:9999; transition: opacity 0.6s, visibility 0.6s; }
.gm-preloader.gm-fade-out { opacity:0; visibility:hidden; pointer-events:none; }
.gm-preloader-inner { text-align:center; }
.gm-preloader-logo { width:110px; height:110px; object-fit:contain; border-radius:50%; border:2px solid var(--accent-color); padding:10px; margin-bottom:1.5rem; animation: gm-pulse 2s infinite; }
.gm-preloader-name { font-family:var(--font-title); font-size:2.2rem; letter-spacing:4px; font-weight:800; color:#fff; }
.gm-preloader-bar { width:140px; height:2px; background:rgba(212,175,55,0.1); margin:1rem auto; border-radius:2px; overflow:hidden; position:relative; }
.gm-preloader-bar::after { content:''; position:absolute; inset:0 auto 0 -100%; width:100%; background:var(--accent-gradient); animation: gm-load 1.4s infinite ease-in-out; }
@keyframes gm-pulse { 0%,100%{ box-shadow:0 0 0 0 rgba(212,175,55,0); } 50%{ box-shadow:0 0 25px 8px rgba(212,175,55,0.2); } }
@keyframes gm-load { 0%{left:-100%} 50%{left:0} 100%{left:100%} }

/* BG */
.gm-bg { position:fixed; inset:0; z-index:-2; background:radial-gradient(circle at 50% 50%, #1a1a1a 0%, #000 100%); overflow:hidden; }
.gm-bg-circle { position:absolute; border-radius:50%; filter:blur(150px); opacity:.08; animation:gm-move 25s infinite alternate; }
.gm-bg-c1 { width:600px; height:600px; background:var(--accent-color); top:-20%; left:-10%; }
.gm-bg-c2 { width:500px; height:500px; background:#f9e2af; bottom:-10%; right:-10%; animation-delay:-5s; }
@keyframes gm-move { to { transform: translate(150px,100px) scale(1.1); } }

/* Scrollbar */
::-webkit-scrollbar { width:8px; }
::-webkit-scrollbar-track { background:#000; }
::-webkit-scrollbar-thumb { background:var(--accent-gradient); border-radius:8px; }

/* Header */
.gm-header { height:auto; min-height:var(--header-height); display:flex; align-items:center; position:fixed; top:0; left:0; width:100%; z-index:1000; background:rgba(0,0,0,0.7); backdrop-filter:blur(20px); border-bottom:2px solid var(--accent-color); transition:all .4s; }
.gm-header.scrolled { min-height:70px; background:rgba(0,0,0,0.9); }
.gm-header-inner { max-width:1400px; margin:0 auto; padding:0 2rem; width:100%; display:flex; justify-content:space-between; align-items:center; }
.gm-logo { display:flex; align-items:center; gap:1rem; }
.gm-logo-img { height:60px; width:60px; object-fit:contain; border-radius:50%; border:1px solid var(--accent-color); transition:.3s; }
.gm-header.scrolled .gm-logo-img { height:45px; width:45px; }
.gm-logo-name { font-family:var(--font-title); font-size:1.8rem; font-weight:800; letter-spacing:2px; text-transform:uppercase; color:#fff; }
.gm-badge { font-size:.85rem; color:var(--accent-color); border:1px solid var(--glass-border); padding:.4rem 1rem; border-radius:12px; background:var(--glass-bg); }

/* Hero */
.gm-hero { padding-top:2rem; padding-bottom:2rem; text-align:center; }
.gm-hero-inner { max-width:1400px; margin:0 auto; padding:0 2rem; }
.gm-hero-tagline { font-size:1.3rem; color:var(--text-muted); font-weight:300; margin-bottom:.5rem; animation: gm-fadeup 1s .1s both; }
.gm-hero-title { font-family:var(--font-title); font-size:clamp(2.5rem,8vw,5.5rem); font-weight:900; background:var(--accent-gradient); -webkit-background-clip:text; background-clip:text; -webkit-text-fill-color:transparent; letter-spacing:-2px; margin-bottom:2rem; animation: gm-fadeup 1s .2s both; }
@keyframes gm-fadeup { from{opacity:0;transform:translateY(30px)} to{opacity:1;transform:none} }

/* Search */
.gm-search-wrap { max-width:500px; margin:0 auto 2.5rem; animation: gm-fadeup 1s .3s both; }
.gm-search-box { display:flex; align-items:center; background:rgba(255,255,255,.03); border:1px solid var(--glass-border); border-radius:20px; padding:0 1.5rem; transition:.3s; }
.gm-search-box:focus-within { border-color:var(--accent-color); box-shadow:var(--accent-shadow); }
.gm-search-icon { color:var(--accent-color); margin-right:1rem; }
.gm-search-input { background:transparent; border:none; color:#fff; padding:1rem 0; width:100%; font-size:1.05rem; outline:none; font-family:var(--font-main); }
.gm-search-input::placeholder { color:var(--text-muted); }
.gm-search-clear { background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:1rem; padding:.5rem; }

/* Category filter */
.gm-cat-filter { display:flex; justify-content:center; gap:.5rem; flex-wrap:wrap; position:sticky; top:calc(var(--header-height) + 10px); z-index:900; padding:.5rem; background:rgba(0,0,0,.5); backdrop-filter:blur(20px); border-radius:20px; border:1px solid var(--glass-border); max-width:fit-content; margin:0 auto 2rem; animation: gm-fadeup 1s .4s both; }
.gm-cat-btn { position:relative; z-index:1; background:transparent; border:none; color:var(--text-muted); padding:.8rem 1.8rem; border-radius:15px; cursor:pointer; font-family:var(--font-main); font-weight:600; transition:color 0.4s ease; outline:none; -webkit-tap-highlight-color:transparent; }
.gm-cat-btn.active { color:#000; }
.gm-cat-btn:hover:not(.active) { color:var(--accent-color); }
.gm-filter-indicator { position:absolute; background:var(--accent-gradient); border-radius:15px; transition:all 0.4s cubic-bezier(0.4,0,0.2,1); z-index:0; box-shadow:var(--accent-shadow); pointer-events:none; }

/* Main */
.gm-main { max-width:1400px; margin:0 auto; padding:0 2rem 4rem; }
.gm-cat-section { margin-bottom:3rem; }
.gm-cat-hdr { display:flex; align-items:center; gap:1.5rem; margin-bottom:1.5rem; }
.gm-cat-title { font-family:var(--font-title); font-size:2.2rem; background:var(--accent-gradient); -webkit-background-clip:text; background-clip:text; -webkit-text-fill-color:transparent; white-space:nowrap; }
.gm-cat-line { flex:1; height:1px; background:var(--glass-border); }

/* Grid */
.gm-grid { display:grid; grid-template-columns:repeat(2,1fr); gap:1.5rem; }
@media(max-width:1024px){ .gm-grid { gap:1rem; } }
@media(max-width:768px){ .gm-grid { gap:.5rem; } }

/* Card */
.gm-card { background:rgba(212,175,55,.02); border:1px solid rgba(212,175,55,.1); border-radius:30px; overflow:hidden; transition:all .4s ease; position:relative; cursor:pointer; backdrop-filter:blur(10px); box-shadow:0 10px 30px rgba(0,0,0,.2); }
.gm-card:hover { transform:translateY(-10px); border-color:rgba(212,175,55,.3); box-shadow:0 20px 50px rgba(0,0,0,.4), 0 0 20px rgba(212,175,55,.05); }
.gm-card-img-wrap { position:relative; height:250px; overflow:hidden; line-height:0; }
.gm-card-img { width:100%; height:100%; object-fit:cover; display:block; transition:transform .6s; }
.gm-card:hover .gm-card-img { transform:scale(1.1); }
.gm-card-no-img { height:140px; background:linear-gradient(135deg,rgba(212,175,55,.06),rgba(212,175,55,.02)); display:flex; align-items:center; justify-content:center; font-size:3.5rem; }
.gm-card-badge { position:absolute; top:1.2rem; right:1.2rem; background:var(--accent-gradient); color:#000; padding:.4rem 1rem; border-radius:10px; font-size:.72rem; font-weight:800; letter-spacing:.5px; }
.gm-card-body { padding:1.5rem; }
@media(max-width:768px){
  .gm-card-img-wrap { height:130px; }
  .gm-card-no-img { height:90px; font-size:2.5rem; }
  .gm-card-body { padding:.8rem; }
  .gm-card-badge { top:.5rem; right:.5rem; padding:.3rem .6rem; font-size:.65rem; }
}
.gm-card-hdr { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:.5rem; gap:.5rem; }
.gm-card-name { font-family:var(--font-title); font-size:1.25rem; font-weight:700; color:#fff; }
@media(max-width:768px){ .gm-card-name { font-size:.85rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:70%; } }
.gm-card-desc { color:var(--text-muted); font-size:.88rem; line-height:1.6; }
@media(max-width:768px){ .gm-card-desc { display:none; } }
.gm-card-price { color:var(--accent-color); font-weight:800; font-size:1.2rem; white-space:nowrap; }
@media(max-width:768px){ .gm-card-price { font-size:.85rem; } }

/* Glow */
.gm-glow-cursor { position:absolute; width:400px; height:400px; background:radial-gradient(circle,rgba(212,175,55,.1) 0%,transparent 70%); border-radius:50%; pointer-events:none; transform:translate(-50%,-50%); z-index:1; opacity:0; transition:opacity .3s; }
.gm-card:hover .gm-glow-cursor { opacity:1; }

/* Footer */
.gm-footer { border-top:1px solid var(--glass-border); padding:2rem; text-align:center; color:var(--text-muted); font-size:.9rem; }

/* Google Review btn */
.gm-review-btn { display:inline-flex; align-items:center; gap:.8rem; padding:.7rem 1.8rem; background:rgba(255,255,255,0.03); border:1px solid var(--glass-border); border-radius:20px; color:#fff; text-decoration:none; font-family:var(--font-title); font-weight:700; font-size:1rem; transition:all .4s; margin-bottom:1rem; cursor:pointer; }
.gm-review-btn:hover { background:var(--accent-gradient); color:#000; transform:translateY(-4px); box-shadow:var(--accent-shadow); }

/* Floating action buttons */
.gm-floating { position:fixed; bottom:30px; left:30px; display:flex; flex-direction:column; gap:1rem; z-index:1000; }
.gm-float-btn { width:55px; height:55px; border-radius:18px; display:flex; align-items:center; justify-content:center; color:white; font-size:1.5rem; cursor:pointer; transition:all .4s cubic-bezier(.4,0,.2,1); box-shadow:0 10px 30px rgba(0,0,0,.3); text-decoration:none; border:2px solid var(--accent-color); backdrop-filter:blur(10px); }
.gm-float-btn:hover { transform:scale(1.1) translateY(-5px); filter:brightness(1.2); }
.gm-float-maps { background:linear-gradient(135deg,rgba(179,29,20,.8),rgba(217,48,37,.8)); box-shadow:0 10px 30px rgba(179,29,20,.4), 0 0 15px rgba(212,175,55,.2); }
.gm-float-call { background:linear-gradient(135deg,rgba(40,167,69,.8),rgba(33,136,56,.8)); box-shadow:0 10px 30px rgba(40,167,69,.4), 0 0 15px rgba(212,175,55,.2); }
@media(max-width:768px){ .gm-floating { bottom:20px; left:20px; } .gm-float-btn { width:48px; height:48px; font-size:1.3rem; } }

/* Modal */
.gm-modal-overlay { position:fixed; inset:0; background:rgba(0,0,0,.85); backdrop-filter:blur(15px); display:flex; align-items:center; justify-content:center; z-index:2000; animation: gm-modal-in .3s ease; }
@keyframes gm-modal-in { from{opacity:0} to{opacity:1} }
.gm-modal { width:90%; max-width:900px; background:rgba(20,20,20,.95); border:1px solid var(--glass-border); border-radius:40px; overflow:hidden; position:relative; display:flex; flex-direction:row; min-height:420px; box-shadow:0 50px 100px rgba(0,0,0,.8); animation: gm-modal-scale .4s cubic-bezier(.4,0,.2,1); }
@keyframes gm-modal-scale { from{transform:scale(.9) translateY(20px)} to{transform:none} }
@media(max-width:768px){ .gm-modal { flex-direction:column; max-height:90vh; overflow-y:auto; border-radius:24px; } }
.gm-modal-img-wrap { flex:1; background:#000; min-height:300px; overflow:hidden; }
.gm-modal-img { width:100%; height:100%; object-fit:cover; display:block; }
@media(max-width:768px){ .gm-modal-img-wrap { min-height:200px; max-height:250px; } }
.gm-modal-body { flex:1; padding:3rem; display:flex; flex-direction:column; justify-content:center; }
@media(max-width:768px){ .gm-modal-body { padding:1.5rem; } }
.gm-modal-badge { background:var(--accent-gradient); color:#000; padding:.3rem .9rem; border-radius:8px; font-size:.72rem; font-weight:800; display:inline-block; margin-bottom:.8rem; }
.gm-modal-title { font-family:var(--font-title); font-size:2.2rem; background:var(--accent-gradient); -webkit-background-clip:text; background-clip:text; -webkit-text-fill-color:transparent; margin-bottom:.5rem; }
@media(max-width:768px){ .gm-modal-title { font-size:1.5rem; } }
.gm-modal-price { color:var(--accent-color); font-weight:800; font-size:1.6rem; margin-bottom:1rem; }
.gm-modal-desc { color:var(--text-muted); line-height:1.8; margin-bottom:1.5rem; }
.gm-modal-meta { display:flex; gap:1.5rem; border-top:1px solid var(--glass-border); padding-top:1.5rem; }
.gm-modal-meta-item { color:var(--accent-color); font-size:.9rem; font-weight:600; }
.gm-modal-close { position:absolute; top:1.5rem; right:1.5rem; background:rgba(255,255,255,.05); border:1px solid var(--glass-border); color:#fff; width:42px; height:42px; border-radius:50%; display:flex; align-items:center; justify-content:center; cursor:pointer; font-size:1.1rem; transition:.3s; z-index:5; }
.gm-modal-close:hover { background:var(--accent-color); color:#000; transform:rotate(90deg); }

/* Back to top */
.gm-back-top { position:fixed; bottom:30px; right:30px; width:50px; height:50px; background:var(--accent-gradient); color:#000; border:none; border-radius:15px; cursor:pointer; font-size:1.3rem; font-weight:bold; z-index:1000; box-shadow:var(--accent-shadow); transition:.4s; }
.gm-back-top:hover { transform:translateY(-5px) scale(1.1); }
@media(max-width:768px){ .gm-back-top { bottom:20px; right:20px; width:44px; height:44px; } }

/* --- RossCafe Light Theme & New Sections --- */
.gm-wrap.light-theme {
    --bg-color: #ffffff;
    --text-color: #121212;
    --text-muted: #555555;
    --glass-bg: rgba(0, 0, 0, 0.02);
    --glass-border: rgba(212, 175, 55, 0.2);
    background-color: var(--bg-color);
    color: var(--text-color);
}
.gm-wrap.light-theme .gm-bg { background: radial-gradient(circle at 50% 50%, #fdfdfd 0%, #ffffff 100%); }
.gm-wrap.light-theme .gm-bg-circle { opacity: 0.05; }
.gm-wrap.light-theme .gm-header { background: rgba(255, 255, 255, 0.9); border-bottom: 5px solid rgba(212, 175, 55, 0.15); }
.gm-wrap.light-theme .gm-header.scrolled { background: rgba(255, 255, 255, 0.95); border-bottom-color: rgba(212,175,55,0.5); }
.gm-wrap.light-theme .gm-logo-name, .gm-wrap.light-theme .gm-card-name, .gm-wrap.light-theme .gm-cat-title, .gm-wrap.light-theme .gm-hero-title { color: #121212; }
.gm-wrap.light-theme .gm-search-box { background: rgba(212, 175, 55, 0.03); }
.gm-wrap.light-theme .gm-search-input, .gm-wrap.light-theme .gm-hero-title { color: #121212; }
.gm-wrap.light-theme .gm-hero-title { background: none; -webkit-text-fill-color: initial; }
.gm-wrap.light-theme .gm-cat-filter, .gm-wrap.light-theme .gm-card { background: rgba(255, 255, 255, 0.8); border-color: rgba(212, 175, 55, 0.3); }
.gm-wrap.light-theme .gm-cat-btn.active { color: #fff; }
.gm-wrap.light-theme .gm-card:hover { box-shadow: 0 20px 40px rgba(0, 0, 0, 0.08); }
.gm-wrap.light-theme .gm-modal-container, .gm-wrap.light-theme .gm-modal-overlay { background: rgba(255,255,255,0.9); }
.gm-wrap.light-theme .gm-modal { background: #fff; box-shadow: 0 30px 60px rgba(0,0,0,0.1); }
.gm-wrap.light-theme .gm-modal-close { background: rgba(0,0,0,0.05); color: #000; }
.gm-wrap.light-theme .gm-modal-title { color: #121212; }
.gm-wrap.light-theme .gm-preloader { background: #ffffff; }
.gm-wrap.light-theme .gm-preloader-name { color: #121212; }
.gm-wrap.light-theme .gm-preloader-bar { background: rgba(0,0,0,0.05); }
.gm-wrap.light-theme .gm-about-container { background: rgba(212, 175, 55, 0.03); }

/* Featured Slider */
.gm-featured-slider { display: flex; overflow-x: auto; gap: 1.5rem; padding-bottom: 1.5rem; scroll-snap-type: x mandatory; scrollbar-width: none; -ms-overflow-style: none; }
.gm-featured-slider::-webkit-scrollbar { display: none; }
.gm-featured-item { flex: 0 0 350px; scroll-snap-align: center; background: rgba(212, 175, 55, 0.02); border: 1px solid rgba(212, 175, 55, 0.1); border-radius: 40px; overflow: hidden; transition: all 0.5s ease; position: relative; box-shadow: 0 10px 30px rgba(0,0,0,0.2); cursor: pointer; }
.gm-featured-item:hover { transform: translateY(-10px); border-color: rgba(212, 175, 55, 0.3); box-shadow: 0 20px 50px rgba(0,0,0,0.4), 0 0 20px rgba(212, 175, 55, 0.05); }
.gm-featured-img { width: 100%; height: 300px; object-fit: cover; display: block; }
.gm-featured-content { padding: 1.5rem; position: absolute; bottom: 0; left: 0; width: 100%; background: linear-gradient(to top, rgba(0, 0, 0, 0.9) 30%, transparent); display: flex; flex-direction: column; gap: 0.2rem; }
.gm-featured-title { font-size: 1.4rem; color: #fff; margin-bottom: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: var(--font-title); font-weight: 700; }
.gm-featured-price { font-size: 1.2rem; color: var(--accent-color); font-weight: 800; }
@media(max-width:768px){ .gm-featured-item { flex: 0 0 280px; } .gm-featured-img { height: 250px; } }

/* About & Insta */
.gm-about-container { display:flex; gap:3rem; background:var(--glass-bg); border:1px solid var(--glass-border); border-radius:30px; padding:3rem; margin-bottom:4rem; align-items:center; }
@media(max-width:768px){ .gm-about-container { flex-direction:column; padding:1.5rem; gap:1.5rem; } }
.gm-about-img { flex:1; width:100%; height:300px; object-fit:cover; border-radius:20px; }
.gm-about-content { flex:1; }
.gm-about-title { font-family:var(--font-title); font-size:2.5rem; margin-bottom:1rem; color:var(--accent-color); }
.gm-about-text { color:var(--text-muted); line-height:1.8; margin-bottom:1.5rem; }
.gm-insta-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:1rem; margin-top:2rem; margin-bottom:4rem; }
@media(max-width:768px){ .gm-insta-grid { grid-template-columns:repeat(2,1fr); gap:0.5rem; } }
.gm-insta-item { aspect-ratio:1; overflow:hidden; border-radius:15px; border:1px solid var(--glass-border); position:relative; }
.gm-insta-item img { width:100%; height:100%; object-fit:cover; transition:transform 0.4s; }
.gm-insta-item:hover img { transform:scale(1.1); }
`;

function GoogleMenu() {
    const { shopName, shopLogo, phoneLandline, phoneMobile, googleMapsUrl } = useSettings();
    const [menu, setMenu] = useState([]);
    const [loading, setLoading] = useState(true);
    const [preloaderDone, setPreloaderDone] = useState(false);
    const [activeCategory, setActiveCategory] = useState(null);
    const [search, setSearch] = useState('');
    const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');

    useEffect(() => {
        localStorage.setItem('theme', theme);
        document.body.style.backgroundColor = theme === 'light' ? '#ffffff' : '#000000';
        return () => {
            document.body.style.backgroundColor = '';
        };
    }, [theme]);
    
    const toggleTheme = () => setTheme(prev => prev === 'dark' ? 'light' : 'dark');
    const [scrolled, setScrolled] = useState(false);
    const [selectedItem, setSelectedItem] = useState(null);
    const catRefs = useRef({});
    const featuredRef = useRef(null);
    const headerRef = useRef(null);
    const filterContainerRef = useRef(null);
    const [headerHeight, setHeaderHeight] = useState(90);
    const [indicatorStyle, setIndicatorStyle] = useState({});

    // Indicator'ı aktif butona kaydır
    useEffect(() => {
        if (!filterContainerRef.current) return;
        const updateIndicator = () => {
            const activeBtn = filterContainerRef.current.querySelector('.gm-cat-btn.active');
            if (activeBtn) {
                setIndicatorStyle({
                    width: `${activeBtn.offsetWidth}px`,
                    height: `${activeBtn.offsetHeight}px`,
                    left: `${activeBtn.offsetLeft}px`,
                    top: `${activeBtn.offsetTop}px`
                });
            }
        };
        setTimeout(updateIndicator, 100); // UI render süresini bekle
        window.addEventListener('resize', updateIndicator);
        return () => window.removeEventListener('resize', updateIndicator);
    }, [activeCategory, menu]);

    // Header yüksekliğini dinamik olarak hesapla
    useEffect(() => {
        if (headerRef.current) {
            setHeaderHeight(headerRef.current.offsetHeight);
        }
        const resizeObserver = new ResizeObserver(entries => {
            for (let entry of entries) {
                setHeaderHeight(entry.target.offsetHeight);
            }
        });
        if (headerRef.current) resizeObserver.observe(headerRef.current);
        return () => resizeObserver.disconnect();
    }, []);

    // Günün Tavsiyesi otomatik kaydırma
    useEffect(() => {
        const interval = setInterval(() => {
            if (featuredRef.current) {
                const el = featuredRef.current;
                const maxScrollLeft = el.scrollWidth - el.clientWidth;
                // Eğer en sona geldiysek başa dön, aksi halde sağa kaydır
                if (el.scrollLeft + 10 >= maxScrollLeft) {
                    el.scrollTo({ left: 0, behavior: 'smooth' });
                } else {
                    el.scrollBy({ left: 300, behavior: 'smooth' });
                }
            }
        }, 3000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        fetch('/api/public/menu')
            .then(r => r.json())
            .then(data => {
                const filtered = data.filter(c => c.name !== 'Sistem');
                setMenu(filtered);
                if (filtered.length > 0) setActiveCategory(filtered[0].id);
                setLoading(false);
                setTimeout(() => setPreloaderDone(true), 700);
            })
            .catch(() => { setLoading(false); setPreloaderDone(true); });
    }, []);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 60);
        window.addEventListener('scroll', onScroll);
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    // Kategori kaydırma yerine doğrudan filtreleme mantığına geçildi.

    // Animate cards on scroll kaldırıldı (DOM karmaşasını önlemek için)

    const handleMouseMove = (e, card) => {
        const glow = card.querySelector('.gm-glow-cursor');
        if (!glow) return;
        const rect = card.getBoundingClientRect();
        glow.style.left = `${e.clientX - rect.left}px`;
        glow.style.top  = `${e.clientY - rect.top}px`;
    };

    const scrollTocat = (id) => {
        setActiveCategory(id);
    };

    const filtered = menu.map(c => ({
        ...c,
        Products: (c.Products || []).filter(p =>
            p.name.toLowerCase().includes(search.toLowerCase()) ||
            (p.description || '').toLowerCase().includes(search.toLowerCase())
        )
    })).filter(c => (!search || c.Products.length > 0) && (activeCategory === null || c.id === activeCategory));

    const displayName = shopName || 'Restoran';

    return (
        <>
            <div className={`gm-wrap ${theme}-theme`} style={{ '--header-height': `${headerHeight}px` }}>
                <style>{css}</style>
                
                {/* BG */}
            <div className="gm-bg">
                <div className="gm-bg-circle gm-bg-c1" />
                <div className="gm-bg-circle gm-bg-c2" />
            </div>

            {/* Preloader */}
            <div className={`gm-preloader${preloaderDone ? ' gm-fade-out' : ''}`}>
                <div className="gm-preloader-inner">
                    {shopLogo && <img src={shopLogo} alt="Logo" className="gm-preloader-logo" onError={e => e.target.style.display='none'} />}
                    <div className="gm-preloader-bar" />
                    <h2 className="gm-preloader-name">{displayName}</h2>
                </div>
            </div>

            {/* Header */}
            <div style={{ minHeight: `${headerHeight}px` }}>
                <header ref={headerRef} className={`gm-header ${scrolled ? 'scrolled' : ''}`}>
                    <div className="gm-header-inner" style={{ flexDirection: 'row', padding: '1rem 2rem', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div className="gm-logo" style={{ justifyContent: 'flex-start', margin: 0 }}>
                            {shopLogo && <img src={shopLogo} alt="logo" className="gm-logo-img" onError={e=>e.target.style.display='none'} />}
                            <span className="gm-logo-name">{displayName}</span>
                        </div>
                        
                        <button onClick={toggleTheme} style={{ 
                            background: 'rgba(20, 20, 20, 0.8)', 
                            border: '1px solid rgba(212, 175, 55, 0.3)', 
                            color: 'var(--accent-color)', 
                            borderRadius: '12px', 
                            cursor: 'pointer', 
                            display: 'flex', 
                            alignItems: 'center', 
                            justifyContent: 'center',
                            width: '45px',
                            height: '45px',
                            fontSize: '1.2rem',
                            boxShadow: '0 4px 15px rgba(0,0,0,0.3)'
                        }}>
                            {theme === 'dark' ? '☀️' : '🌙'}
                        </button>
                    </div>
                </header>
            </div>

                {/* Hero */}
                <section className="gm-hero">
                    <div className="gm-hero-inner">
                        {(() => {
                            const featuredItems = menu.flatMap(c => c.Products || [])
                                .filter(p => p.isFeatured)
                                .sort((a, b) => a.featuredOrder - b.featuredOrder);
                            return featuredItems.length > 0 && !search && (
                                <div style={{ marginBottom: '1rem', width: '100%' }}>
                                    <div className="gm-cat-hdr" style={{ justifyContent: 'center', marginBottom: '0.5rem' }}>
                                        <h2 className="gm-cat-title" style={{ animation: 'gm-fadeup 1s 0.1s both', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                            <span style={{ fontSize: '2.5rem', marginRight: '10px' }}>★</span>
                                            Günün Tavsiyeleri
                                        </h2>
                                    </div>
                                    <p style={{ textAlign: 'center', color: 'var(--text-muted)', marginBottom: '2rem', animation: 'gm-fadeup 1s 0.1s both', fontSize: '1.1rem' }}>Şefimizin sizin için seçtiği özel lezzetler</p>
                                    
                                    <div ref={featuredRef} className="gm-featured-slider" style={{ animation: 'gm-fadeup 1s 0.2s both' }}>
                                        {featuredItems.map(prod => (
                                            <article key={`feat-${prod.id}`} className="gm-featured-item" onClick={() => setSelectedItem({...prod, categoryName: 'Tavsiye'})}>
                                                {prod.imageUrl ? (
                                                    <img src={prod.imageUrl} alt={prod.name} className="gm-featured-img" loading="lazy" />
                                                ) : <div className="gm-featured-img" style={{background:'linear-gradient(135deg,rgba(212,175,55,.06),rgba(212,175,55,.02))',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'3.5rem'}}>🍽️</div>}
                                                <div className="gm-featured-content">
                                                    <h3 className="gm-featured-title">{prod.name}</h3>
                                                    <span className="gm-featured-price">{prod.price} TL</span>
                                                </div>
                                            </article>
                                        ))}
                                    </div>
                                </div>
                            );
                        })()}

                        <div style={{ textAlign: 'center', padding: '1rem 0 2rem', animation: 'gm-fadeup 1s 0.3s both' }}>
                            <h2 className="gm-hero-title" style={{ fontSize: 'clamp(2rem,6vw,4rem)', margin: '0 0 0.5rem 0' }}>Lezzetin Senfonisi</h2>
                            <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>Saray Etli Pide'de gerçek gastronomi deneyimini yaşayın.</p>
                        </div>
                        <div className="gm-search-wrap">
                            <div className="gm-search-box">
                                <span className="gm-search-icon">🔍</span>
                                <input
                                    className="gm-search-input"
                                    placeholder="Lezzet ara..."
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                />
                                {search && <button className="gm-search-clear" onClick={() => setSearch('')}>✕</button>}
                            </div>
                        </div>
                        <div className="gm-cat-filter" ref={filterContainerRef}>
                            <div className="gm-filter-indicator" style={indicatorStyle} />
                            <button
                                className={`gm-cat-btn${activeCategory === null ? ' active' : ''}`}
                                onClick={() => scrollTocat(null)}
                            >
                                Tümü
                            </button>
                            {menu.map(c => (
                                <button
                                    key={c.id}
                                    className={`gm-cat-btn${activeCategory === c.id ? ' active' : ''}`}
                                    onClick={() => scrollTocat(c.id)}
                                >
                                    {c.name}
                                </button>
                            ))}
                        </div>
                    </div>
                </section>

                {/* Menu Items */}
                <main className="gm-main">


                    {filtered.length === 0 && !loading && (
                        <div style={{ textAlign:'center', padding:'5rem', color:'var(--text-muted)' }}>
                            <div style={{fontSize:'4rem',marginBottom:'1rem'}}>🔍</div>
                            <p>Aradığınız ürün bulunamadı.</p>
                        </div>
                    )}
                    {filtered.map(cat => (
                        <section key={cat.id} ref={el => catRefs.current[cat.id] = el} className="gm-cat-section">
                            <div className="gm-cat-hdr">
                                <h2 className="gm-cat-title">{cat.name}</h2>
                                <div className="gm-cat-line" />
                            </div>
                            <div className="gm-grid">
                                {cat.Products && cat.Products.length > 0 ? cat.Products.map(prod => (
                                    <article
                                        key={prod.id}
                                        className="gm-card"
                                        onClick={() => setSelectedItem({ ...prod, categoryName: cat.name })}
                                        onMouseMove={e => handleMouseMove(e, e.currentTarget)}
                                    >
                                        <div className="gm-glow-cursor" />
                                        {prod.imageUrl
                                            ? <div className="gm-card-img-wrap">
                                                <img src={prod.imageUrl} alt={prod.name} className="gm-card-img" loading="lazy" />
                                                <span className="gm-card-badge">{cat.name.toUpperCase()}</span>
                                              </div>
                                            : <div className="gm-card-no-img">🍽️</div>
                                        }
                                        <div className="gm-card-body">
                                            <div className="gm-card-hdr">
                                                <h3 className="gm-card-name">{prod.name}</h3>
                                                <span className="gm-card-price">{prod.price} TL</span>
                                            </div>
                                            {prod.description && <p className="gm-card-desc">{prod.description}</p>}
                                        </div>
                                    </article>
                                )) : (
                                    <p style={{color:'var(--text-muted)',padding:'1rem',gridColumn:'1/-1'}}>Bu kategoride ürün yok.</p>
                                )}
                            </div>
                        </section>
                    ))}

                </main>

                {/* Footer */}
                <footer className="gm-footer">
                    <p>© {new Date().getFullYear()} {displayName} &nbsp;—&nbsp; Dijital Menü Sistemi</p>
                </footer>

                {/* Floating Buttons — Contact & Google Maps */}
                {(googleMapsUrl || phoneLandline || phoneMobile) && (
                    <div className="gm-floating">
                        {phoneMobile && (
                            <a href={`tel:${phoneMobile.replace(/\s+/g, '')}`} className="gm-float-btn gm-float-call" title="Ara (GSM)">
                                📱
                            </a>
                        )}
                        {phoneLandline && (
                            <a href={`tel:${phoneLandline.replace(/\s+/g, '')}`} className="gm-float-btn gm-float-call" title="Ara (Sabit)">
                                📞
                            </a>
                        )}
                        {googleMapsUrl && (
                            <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" className="gm-float-btn gm-float-maps" title="Konumumuz">
                                📍
                            </a>
                        )}
                    </div>
                )}

                {/* Product Detail Modal */}
                {selectedItem && (
                    <div className="gm-modal-overlay" onClick={e => { if (e.target === e.currentTarget) setSelectedItem(null); }}>
                        <div className="gm-modal">
                            <button className="gm-modal-close" onClick={() => setSelectedItem(null)}>✕</button>
                            {selectedItem.imageUrl && (
                                <div className="gm-modal-img-wrap">
                                    <img src={selectedItem.imageUrl} alt={selectedItem.name} className="gm-modal-img" />
                                </div>
                            )}
                            <div className="gm-modal-body">
                                <span className="gm-modal-badge">{selectedItem.categoryName.toUpperCase()}</span>
                                <h2 className="gm-modal-title">{selectedItem.name}</h2>
                                <p className="gm-modal-price">{selectedItem.price} TL</p>
                                {selectedItem.description && <p className="gm-modal-desc">{selectedItem.description}</p>}
                                <div className="gm-modal-meta">
                                    <span className="gm-modal-meta-item">🌿 Taze Malzeme</span>
                                    <span className="gm-modal-meta-item">⏱️ Hızlı Servis</span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Back to top */}
                {scrolled && (
                    <button className="gm-back-top" onClick={() => window.scrollTo({top:0,behavior:'smooth'})}>↑</button>
                )}
            </div>
        </>
    );
}

export default GoogleMenu;
