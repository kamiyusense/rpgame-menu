// スマホに出す案内のページ（つなぎ直し・開けないアドレス・公開の入口）を、9つの言葉で組み立てる。
//   ・鍵の無い人に画面の辞書（public/i18n）のファイルは開かせない。ここで要る文だけを HTML に入れて返す。
//   ・外の部品もスクリプトも読まない（ただの HTML）。鍵・ボットの名前・入れられた文字・相手の Host は入れない。
//   ・画面の場所の名前（せってい など）は画面の辞書から引くので、PC の画面に出る言葉とくい違わない。
import { detectLang, langOf, tl } from '../public/i18n/index.js'

const EN = 'en'

/** 案内の文。{settings}・{view}・{more}・{pair}・{connect} は PC の画面の言葉、{digits}・{sec} は数。 */
export const PAGE_WORDS = Object.freeze({
  ja: Object.freeze({
    title: 'つなぎ直してください',
    why: 'つなぐ鍵が合いません（鍵が作り直されたか、まだつないでいません）。',
    qr: 'PC の「{settings} → {view}」で QR を出し、スマホのカメラで読んで開き直してください。',
    icon: 'iPhone でホーム画面のアイコンから開いている場合は、QR ではなく、下の欄にペアリングコードを入れてください（アイコンと Safari は、つなぐ鍵を別々に覚えています）。コードは PC の「{settings} → {view} → {more} → {pair}」で出せます。',
    again: 'それでも入れないときは、古いアイコンを消して、ホーム画面に追加し直してください。',
    form: 'ペアリングコードでつなぐ',
    label: 'PC に出した {digits} 桁のコード（{sec}秒・1回だけ使えます）',
    submit: 'つなぐ',
    note: 'ホーム画面のアイコンから開いたままでも、このコードで入れます（追加し直さなくて大丈夫です）。',
    short: 'つなぐ鍵が合いません。PC の「{settings} → {view}」で QR を出して開き直すか、PC に出した {digits} 桁のペアリングコードを上の欄に入れてください。',
    hostTitle: 'このアドレスからは開けません',
    host1: 'このアドレス（ホスト名）は、PC の設定で許されていません。Tailscale の名前が変わったか、古いアドレスを開いています。',
    host2: 'PC の「{settings} → {view}」で「{connect}」を押し、新しい QR をスマホのカメラで読んで開き直してください。',
    hostShort: 'このアドレスは PC の設定で許されていません。PC の「{settings} → {view}」で新しい QR を出し、開き直してください。',
    funnelTitle: '公開の入口からは開けません',
    funnel1: 'この入口はインターネットに公開されている（Tailscale Funnel）ため、開けないようにしてあります。',
    funnel2: 'PC で Funnel を止め、あなたの Tailscale（tailnet）の中だけで届く通り道（Tailscale Serve）にしてから、QR を出し直してください。',
    funnelShort: 'この入口は公開（Tailscale Funnel）なので開けません。PC で Funnel を止め、Tailscale Serve にしてから QR を出し直してください。',
    bad_code: 'コードが合いません。PC に出ている新しいコードを入れてください。',
    rate_limited: 'まちがいが続いたので、しばらく受け付けません。1分ほど待ってから、PC で新しいコードを出してください。',
    cross_site_blocked: 'この画面から送り直してください。',
    bad_request: 'うまく受け取れませんでした。もう一度、コードを入れて送ってください。',
    payload_too_large: '送られたものが大きすぎます。PC に出ている数字のコードだけを入れてください。'
  }),
  en: Object.freeze({
    title: 'Please reconnect',
    why: 'The access key does not match (the key was made again, or this device is not connected yet).',
    qr: 'On the PC, open {settings} → {view}, show the QR code, then read it with the phone camera and open it again.',
    icon: 'If you opened this from a home screen icon on an iPhone, use a pairing code below (the icon does not share its connection with Safari, so the QR code does not help). On the PC: {settings} → {view} → {more} → {pair}.',
    again: 'If you still cannot connect, delete the old icon and add it to the home screen again.',
    form: 'Connect with a pairing code',
    label: 'The {digits}-digit code shown on the PC ({sec} sec, one use)',
    submit: 'Connect',
    note: 'This code also works when you opened the page from the home screen icon (no need to add it again).',
    short: 'The access key does not match. Show the QR code on the PC ({settings} → {view}) and open it in the browser. From a home screen icon, enter the {digits}-digit pairing code from the PC in the box above.',
    hostTitle: 'This address cannot be opened',
    host1: 'This address (host name) is not allowed by the PC settings. The Tailscale name may have changed, or this is an old address.',
    host2: 'On the PC, open {settings} → {view}, press {connect}, then read the new QR code with the phone camera and open it again.',
    hostShort: 'This address is not allowed by the PC settings. On the PC, open {settings} → {view}, show a new QR code, and open it again.',
    funnelTitle: 'This public entrance cannot be opened',
    funnel1: 'This entrance is open to the internet (Tailscale Funnel), so it is blocked.',
    funnel2: 'On the PC, turn Funnel off, use Tailscale Serve (only inside your tailnet), then show a new QR code.',
    funnelShort: 'This entrance is public (Tailscale Funnel), so it is blocked. Turn Funnel off on the PC, use Tailscale Serve (only inside your tailnet), then show a new QR code.',
    bad_code: 'That code did not work. Enter the new code shown on the PC.',
    rate_limited: 'Too many attempts. Wait about a minute, then get a new code on the PC.',
    cross_site_blocked: 'Please send it again from this page.',
    bad_request: 'That could not be read. Enter the code and send it again.',
    payload_too_large: 'That was too large. Enter only the number code shown on the PC.'
  }),
  'zh-CN': Object.freeze({
    title: '请重新连接',
    why: '连接密钥不匹配（密钥已重新生成，或此设备尚未连接）。',
    qr: '请在电脑的「{settings} → {view}」显示 QR 码，用手机相机扫描后重新打开。',
    icon: '如果是从 iPhone 主屏幕图标打开的，请不要用 QR 码，而是在下方输入配对码（图标与 Safari 分别保存连接密钥）。配对码可在电脑的「{settings} → {view} → {more} → {pair}」生成。',
    again: '如果仍然无法连接，请删除旧图标，然后重新添加到主屏幕。',
    form: '用配对码连接',
    label: '电脑上显示的 {digits} 位配对码（{sec}秒内有效，仅可使用1次）',
    submit: '连接',
    note: '从主屏幕图标打开时也可使用此配对码（无需重新添加）。',
    short: '连接密钥不匹配。请在电脑的「{settings} → {view}」显示 QR 码后重新打开，或在上方输入 {digits} 位配对码。',
    hostTitle: '无法从此地址打开',
    host1: '电脑的设置不允许此地址（主机名）。Tailscale 的名称可能已更改，或者这是旧地址。',
    host2: '请在电脑的「{settings} → {view}」按「{connect}」，用手机相机扫描新的 QR 码后重新打开。',
    hostShort: '电脑的设置不允许此地址。请在电脑的「{settings} → {view}」显示新的 QR 码后重新打开。',
    funnelTitle: '无法从公开入口打开',
    funnel1: '此入口对互联网公开（Tailscale Funnel），因此已被阻止。',
    funnel2: '请在电脑上关闭 Funnel，改用仅在自己的 tailnet 内可达的 Tailscale Serve，然后重新显示 QR 码。',
    funnelShort: '此入口是公开的（Tailscale Funnel），因此已被阻止。请关闭 Funnel，改用 Tailscale Serve（仅限 tailnet 内）后重新显示 QR 码。',
    bad_code: '配对码不正确。请输入电脑上显示的新配对码。',
    rate_limited: '连续输错，暂时无法受理。请等待约1分钟，然后在电脑上生成新的配对码。',
    cross_site_blocked: '请从此页面重新发送。',
    bad_request: '未能正确接收。请重新输入配对码并发送。',
    payload_too_large: '发送的内容过大。请只输入电脑上显示的数字配对码。'
  }),
  'zh-TW': Object.freeze({
    title: '請重新連線',
    why: '連線金鑰不符（金鑰已重新產生，或此裝置尚未連線）。',
    qr: '請在電腦的「{settings} → {view}」顯示 QR 碼，用手機相機掃描後重新開啟。',
    icon: '如果是從 iPhone 主畫面圖示開啟的，請不要用 QR 碼，而是在下方輸入配對碼（圖示與 Safari 分別保存連線金鑰）。配對碼可在電腦的「{settings} → {view} → {more} → {pair}」產生。',
    again: '如果仍然無法連線，請刪除舊圖示，然後重新加入主畫面。',
    form: '用配對碼連線',
    label: '電腦上顯示的 {digits} 位配對碼（{sec}秒內有效，僅可使用1次）',
    submit: '連線',
    note: '從主畫面圖示開啟時也可使用此配對碼（無需重新加入）。',
    short: '連線金鑰不符。請在電腦的「{settings} → {view}」顯示 QR 碼後重新開啟，或在上方輸入 {digits} 位配對碼。',
    hostTitle: '無法從此位址開啟',
    host1: '電腦的設定不允許此位址（主機名稱）。Tailscale 的名稱可能已變更，或者這是舊位址。',
    host2: '請在電腦的「{settings} → {view}」按「{connect}」，用手機相機掃描新的 QR 碼後重新開啟。',
    hostShort: '電腦的設定不允許此位址。請在電腦的「{settings} → {view}」顯示新的 QR 碼後重新開啟。',
    funnelTitle: '無法從公開入口開啟',
    funnel1: '此入口對網際網路公開（Tailscale Funnel），因此已被封鎖。',
    funnel2: '請在電腦上關閉 Funnel，改用僅在自己的 tailnet 內可達的 Tailscale Serve，然後重新顯示 QR 碼。',
    funnelShort: '此入口是公開的（Tailscale Funnel），因此已被封鎖。請關閉 Funnel，改用 Tailscale Serve（僅限 tailnet 內）後重新顯示 QR 碼。',
    bad_code: '配對碼不正確。請輸入電腦上顯示的新配對碼。',
    rate_limited: '連續輸入錯誤，暫時無法受理。請等待約1分鐘，然後在電腦上產生新的配對碼。',
    cross_site_blocked: '請從此頁面重新送出。',
    bad_request: '未能正確接收。請重新輸入配對碼並送出。',
    payload_too_large: '送出的內容過大。請只輸入電腦上顯示的數字配對碼。'
  }),
  ko: Object.freeze({
    title: '다시 연결해 주세요',
    why: '연결 키가 맞지 않습니다 (키가 새로 만들어졌거나, 아직 연결하지 않은 기기입니다).',
    qr: 'PC의 "{settings} → {view}"에서 QR 코드를 표시하고, 휴대폰 카메라로 읽어 다시 여세요.',
    icon: 'iPhone 홈 화면의 아이콘으로 열었다면 QR 코드 대신 아래에 페어링 코드를 입력하세요 (아이콘과 Safari는 연결 키를 따로 기억합니다). 코드는 PC의 "{settings} → {view} → {more} → {pair}"에서 만들 수 있습니다.',
    again: '그래도 연결되지 않으면 이전 아이콘을 지우고 홈 화면에 다시 추가하세요.',
    form: '페어링 코드로 연결',
    label: 'PC에 표시된 {digits}자리 코드 ({sec}초, 1회만 사용 가능)',
    submit: '연결',
    note: '홈 화면 아이콘으로 연 상태에서도 이 코드로 연결할 수 있습니다 (다시 추가하지 않아도 됩니다).',
    short: '연결 키가 맞지 않습니다. PC의 "{settings} → {view}"에서 QR 코드를 표시해 다시 열거나, 위에 {digits}자리 페어링 코드를 입력하세요.',
    hostTitle: '이 주소에서는 열 수 없습니다',
    host1: '이 주소(호스트 이름)는 PC 설정에서 허용되지 않았습니다. Tailscale 이름이 바뀌었거나 이전 주소입니다.',
    host2: 'PC의 "{settings} → {view}"에서 "{connect}"을 누르고, 새 QR 코드를 휴대폰 카메라로 읽어 다시 여세요.',
    hostShort: '이 주소는 PC 설정에서 허용되지 않았습니다. PC의 "{settings} → {view}"에서 새 QR 코드를 표시해 다시 여세요.',
    funnelTitle: '공개 입구에서는 열 수 없습니다',
    funnel1: '이 입구는 인터넷에 공개되어 있어 (Tailscale Funnel) 막아 두었습니다.',
    funnel2: 'PC에서 Funnel을 끄고, 내 tailnet 안에서만 닿는 Tailscale Serve로 바꾼 뒤 QR 코드를 다시 표시하세요.',
    funnelShort: '이 입구는 공개(Tailscale Funnel)라서 막혀 있습니다. Funnel을 끄고 Tailscale Serve(tailnet 안에서만)로 바꾼 뒤 QR 코드를 다시 표시하세요.',
    bad_code: '코드가 맞지 않습니다. PC에 표시된 새 코드를 입력하세요.',
    rate_limited: '틀린 입력이 이어져 잠시 접수하지 않습니다. 1분 정도 기다린 뒤 PC에서 새 코드를 만들어 주세요.',
    cross_site_blocked: '이 화면에서 다시 보내 주세요.',
    bad_request: '제대로 받지 못했습니다. 코드를 다시 입력해 보내 주세요.',
    payload_too_large: '보낸 내용이 너무 큽니다. PC에 표시된 숫자 코드만 입력하세요.'
  }),
  es: Object.freeze({
    title: 'Vuelve a conectar',
    why: 'La clave de acceso no coincide (se creó una nueva o este dispositivo aún no está conectado).',
    qr: 'En el PC, abre {settings} → {view}, muestra el código QR, léelo con la cámara del móvil y ábrelo de nuevo.',
    icon: 'Si abriste esto desde un icono de la pantalla de inicio del iPhone, usa un código de emparejamiento aquí abajo (el icono no comparte la conexión con Safari, así que el QR no sirve). En el PC: {settings} → {view} → {more} → {pair}.',
    again: 'Si aún no puedes conectar, borra el icono antiguo y añádelo otra vez a la pantalla de inicio.',
    form: 'Conectar con un código de emparejamiento',
    label: 'Código de {digits} cifras que muestra el PC ({sec} s, un solo uso)',
    submit: 'Conectar',
    note: 'Este código también sirve si abriste la página desde el icono de inicio (no hace falta añadirlo otra vez).',
    short: 'La clave de acceso no coincide. Muestra el QR en el PC ({settings} → {view}) y ábrelo de nuevo, o escribe arriba el código de {digits} cifras.',
    hostTitle: 'No se puede abrir desde esta dirección',
    host1: 'Los ajustes del PC no permiten esta dirección (nombre de host). Puede que el nombre de Tailscale haya cambiado o que sea una dirección antigua.',
    host2: 'En el PC, abre {settings} → {view}, pulsa {connect}, lee el nuevo código QR con la cámara del móvil y ábrelo de nuevo.',
    hostShort: 'Los ajustes del PC no permiten esta dirección. En el PC, abre {settings} → {view}, muestra un QR nuevo y ábrelo de nuevo.',
    funnelTitle: 'No se puede abrir desde la entrada pública',
    funnel1: 'Esta entrada está abierta a internet (Tailscale Funnel), por eso está bloqueada.',
    funnel2: 'En el PC, desactiva Funnel, usa Tailscale Serve (solo dentro de tu tailnet) y muestra un QR nuevo.',
    funnelShort: 'Esta entrada es pública (Tailscale Funnel) y está bloqueada. Desactiva Funnel, usa Tailscale Serve (solo dentro de tu tailnet) y muestra un QR nuevo.',
    bad_code: 'El código no coincide. Escribe el código nuevo que muestra el PC.',
    rate_limited: 'Demasiados intentos fallidos. Espera un minuto y genera un código nuevo en el PC.',
    cross_site_blocked: 'Envíalo otra vez desde esta página.',
    bad_request: 'No se pudo leer. Escribe el código y envíalo otra vez.',
    payload_too_large: 'El envío es demasiado grande. Escribe solo el código numérico que muestra el PC.'
  }),
  pt: Object.freeze({
    title: 'Reconecte-se',
    why: 'A chave de acesso não confere (foi criada outra ou este aparelho ainda não está conectado).',
    qr: 'No PC, abra {settings} → {view}, mostre o código QR, leia com a câmera do celular e abra de novo.',
    icon: 'Se você abriu pelo ícone da tela de início do iPhone, use um código de pareamento abaixo (o ícone não compartilha a conexão com o Safari, então o QR não ajuda). No PC: {settings} → {view} → {more} → {pair}.',
    again: 'Se ainda não conectar, apague o ícone antigo e adicione-o de novo à tela de início.',
    form: 'Conectar com um código de pareamento',
    label: 'Código de {digits} dígitos mostrado no PC ({sec} s, uso único)',
    submit: 'Conectar',
    note: 'Este código também funciona pelo ícone da tela de início (não é preciso adicioná-lo de novo).',
    short: 'A chave de acesso não confere. Mostre o QR no PC ({settings} → {view}) e abra de novo, ou digite acima o código de {digits} dígitos.',
    hostTitle: 'Não é possível abrir por este endereço',
    host1: 'As configurações do PC não permitem este endereço (nome do host). O nome no Tailscale pode ter mudado ou este é um endereço antigo.',
    host2: 'No PC, abra {settings} → {view}, clique em {connect}, leia o novo código QR com a câmera do celular e abra de novo.',
    hostShort: 'As configurações do PC não permitem este endereço. No PC, abra {settings} → {view}, mostre um novo QR e abra de novo.',
    funnelTitle: 'Não é possível abrir pela entrada pública',
    funnel1: 'Esta entrada está aberta à internet (Tailscale Funnel), por isso está bloqueada.',
    funnel2: 'No PC, desligue o Funnel, use o Tailscale Serve (só dentro da sua tailnet) e mostre um novo QR.',
    funnelShort: 'Esta entrada é pública (Tailscale Funnel) e está bloqueada. Desligue o Funnel, use o Tailscale Serve (só dentro da sua tailnet) e mostre um novo QR.',
    bad_code: 'O código não confere. Digite o novo código mostrado no PC.',
    rate_limited: 'Muitas tentativas erradas. Espere cerca de 1 minuto e gere um novo código no PC.',
    cross_site_blocked: 'Envie de novo por esta página.',
    bad_request: 'Não foi possível ler. Digite o código e envie de novo.',
    payload_too_large: 'O envio é grande demais. Digite só o código numérico mostrado no PC.'
  }),
  fr: Object.freeze({
    title: 'Veuillez vous reconnecter',
    why: "La clé d'accès ne correspond pas (elle a été recréée, ou cet appareil n'est pas encore connecté).",
    qr: "Sur le PC, ouvrez {settings} → {view}, affichez le QR code, scannez-le avec l'appareil photo du mobile et rouvrez la page.",
    icon: "Si vous avez ouvert cette page depuis une icône de l'écran d'accueil de l'iPhone, utilisez un code d'appairage ci-dessous (l'icône ne partage pas sa connexion avec Safari, le QR code n'aide donc pas). Sur le PC : {settings} → {view} → {more} → {pair}.",
    again: "Si la connexion échoue encore, supprimez l'ancienne icône et ajoutez-la de nouveau à l'écran d'accueil.",
    form: "Se connecter avec un code d'appairage",
    label: 'Code à {digits} chiffres affiché sur le PC ({sec} s, usage unique)',
    submit: 'Se connecter',
    note: "Ce code fonctionne aussi depuis l'icône de l'écran d'accueil (inutile de l'ajouter de nouveau).",
    short: "La clé d'accès ne correspond pas. Affichez le QR code sur le PC ({settings} → {view}) et rouvrez la page, ou saisissez ci-dessus le code à {digits} chiffres.",
    hostTitle: "Impossible d'ouvrir depuis cette adresse",
    host1: "Les réglages du PC n'autorisent pas cette adresse (nom d'hôte). Le nom Tailscale a peut-être changé, ou cette adresse est ancienne.",
    host2: "Sur le PC, ouvrez {settings} → {view}, cliquez sur {connect}, scannez le nouveau QR code avec l'appareil photo du mobile et rouvrez la page.",
    hostShort: "Les réglages du PC n'autorisent pas cette adresse. Sur le PC, ouvrez {settings} → {view}, affichez un nouveau QR code et rouvrez la page.",
    funnelTitle: "Impossible d'ouvrir depuis l'entrée publique",
    funnel1: 'Cette entrée est ouverte à Internet (Tailscale Funnel), elle est donc bloquée.',
    funnel2: 'Sur le PC, désactivez Funnel, utilisez Tailscale Serve (uniquement dans votre tailnet), puis affichez un nouveau QR code.',
    funnelShort: 'Cette entrée est publique (Tailscale Funnel) et donc bloquée. Désactivez Funnel, utilisez Tailscale Serve (uniquement dans votre tailnet), puis affichez un nouveau QR code.',
    bad_code: 'Le code ne correspond pas. Saisissez le nouveau code affiché sur le PC.',
    rate_limited: "Trop d'essais incorrects. Patientez environ une minute, puis générez un nouveau code sur le PC.",
    cross_site_blocked: 'Veuillez renvoyer depuis cette page.',
    bad_request: 'Lecture impossible. Saisissez le code et renvoyez-le.',
    payload_too_large: "L'envoi est trop volumineux. Saisissez uniquement le code à chiffres affiché sur le PC."
  }),
  de: Object.freeze({
    title: 'Bitte neu verbinden',
    why: 'Der Zugangsschlüssel passt nicht (er wurde neu erstellt, oder dieses Gerät ist noch nicht verbunden).',
    qr: 'Öffne am PC {settings} → {view}, zeige den QR-Code an, lies ihn mit der Handykamera und öffne die Seite neu.',
    icon: 'Wenn du auf dem iPhone über ein Symbol auf dem Home-Bildschirm gekommen bist, gib unten einen Kopplungscode ein (das Symbol teilt seine Verbindung nicht mit Safari, der QR-Code hilft also nicht). Am PC: {settings} → {view} → {more} → {pair}.',
    again: 'Klappt es trotzdem nicht, lösche das alte Symbol und füge es neu zum Home-Bildschirm hinzu.',
    form: 'Mit Kopplungscode verbinden',
    label: '{digits}-stelliger Code vom PC ({sec} s, nur einmal gültig)',
    submit: 'Verbinden',
    note: 'Dieser Code funktioniert auch über das Symbol auf dem Home-Bildschirm (kein erneutes Hinzufügen nötig).',
    short: 'Der Zugangsschlüssel passt nicht. Zeige am PC den QR-Code an ({settings} → {view}) und öffne die Seite neu, oder gib oben den {digits}-stelligen Code ein.',
    hostTitle: 'Diese Adresse lässt sich nicht öffnen',
    host1: 'Die PC-Einstellungen erlauben diese Adresse (Hostname) nicht. Der Tailscale-Name hat sich geändert, oder die Adresse ist alt.',
    host2: 'Öffne am PC {settings} → {view}, drücke {connect}, lies den neuen QR-Code mit der Handykamera und öffne die Seite neu.',
    hostShort: 'Die PC-Einstellungen erlauben diese Adresse nicht. Öffne am PC {settings} → {view}, zeige einen neuen QR-Code an und öffne die Seite neu.',
    funnelTitle: 'Der öffentliche Zugang lässt sich nicht öffnen',
    funnel1: 'Dieser Zugang ist zum Internet offen (Tailscale Funnel) und deshalb gesperrt.',
    funnel2: 'Schalte am PC Funnel aus, nutze Tailscale Serve (nur innerhalb deines tailnet) und zeige einen neuen QR-Code an.',
    funnelShort: 'Dieser Zugang ist öffentlich (Tailscale Funnel) und deshalb gesperrt. Schalte Funnel aus, nutze Tailscale Serve (nur innerhalb deines tailnet) und zeige einen neuen QR-Code an.',
    bad_code: 'Der Code stimmt nicht. Gib den neuen Code ein, den der PC anzeigt.',
    rate_limited: 'Zu viele Fehlversuche. Warte etwa eine Minute und erzeuge dann am PC einen neuen Code.',
    cross_site_blocked: 'Bitte sende es von dieser Seite aus noch einmal.',
    bad_request: 'Das konnte nicht gelesen werden. Gib den Code ein und sende ihn noch einmal.',
    payload_too_large: 'Das war zu groß. Gib nur den Zahlencode ein, den der PC anzeigt.'
  })
})
/** まちがいの知らせの名前（これ以外は画面に出さない）。 */
const NOTICES = Object.freeze(['bad_code', 'rate_limited', 'cross_site_blocked', 'bad_request', 'payload_too_large'])

/**
 * 案内の言葉。Accept-Language で強く望まれた順に見て、9つの中にある最初の言葉。
 * 見出しが無い・読めない・どれでもよい（*）・9つに無い言葉だけのときは英語。
 */
export function pageLangOf(header) {
  if (typeof header !== 'string' || !header.trim() || header.length > 1000) return EN
  const wants = []
  for (const part of header.split(',').slice(0, 20)) {
    const [rawTag, ...params] = part.trim().toLowerCase().split(';')
    const tag = rawTag.trim()
    if (!/^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/.test(tag)) continue
    let q = 1
    for (const p of params) {
      const m = /^\s*q\s*=\s*([01](?:\.\d{0,3})?)\s*$/.exec(p)
      if (m) q = Number(m[1])
    }
    if (q > 0 && q <= 1) wants.push({ tag, q })
  }
  // 同じ強さなら、先に書いてあるほう（sort は順を変えない）。detectLang は知らない言葉を 'en' にするので、本物の英語だけを英語と数える。
  for (const { tag } of wants.sort((a, b) => b.q - a.q)) {
    const lang = detectLang(tag)
    if (lang !== EN || tag === EN || tag.startsWith('en-')) return lang
  }
  return EN
}

const own = (lang) => langOf(lang) || EN
/** lang の言葉の文（差し込みを入れたもの）。 */
const words = (lang, vars) => {
  const l = own(lang)
  const all = { settings: tl(l, 'せってい'), view: tl(l, 'スマホで見る'), more: tl(l, 'くわしい設定'), pair: tl(l, 'ペアリングコード'), connect: tl(l, 'スマホでつなぐ'), ...vars }
  return (key) => PAGE_WORDS[l][key].replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(all, k) ? String(all[k]) : m))
}

// ノッチ・ホームバーのある iPhone（横向き・ホーム画面から開いたとき）で、字が隠れない余白。
const PAGE_HEAD = '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#19133f">'
const PAGE_CSS = 'html{-webkit-text-size-adjust:100%;background:#19133f}body{margin:0;padding:max(24px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:#19133f;color:#f4f1ff;font:16px/1.7 system-ui,sans-serif;overflow-wrap:anywhere}h1{font-size:20px}p{max-width:36em}small{color:#c9c2ee}'
const PAIR_PAGE_CSS = `${PAGE_CSS}h2{font-size:16px;margin:0 0 4px}form{max-width:22em;margin:20px 0;padding:14px;border:1px solid #6a5fc0;border-radius:8px;background:#221a55}label{display:block;margin:6px 0}input{box-sizing:border-box;width:100%;min-height:48px;padding:8px 10px;font:22px/1.2 ui-monospace,monospace;letter-spacing:.12em;text-align:center;color:#19133f;background:#fff;border:2px solid #b9b0f5;border-radius:6px}button{width:100%;min-height:48px;margin-top:10px;font:inherit;font-weight:700;color:#19133f;background:#ffd966;border:0;border-radius:6px}.ng{padding:8px 10px;border:2px solid #ff8f8f;border-radius:6px;background:#4a1d3f}`
/**
 * コードの欄。PC の画面は「1234-5678」の形で出すので、ハイフン・空白・全角の数字も入れられるようにする
 * （前は pattern="[0-9 ]*" で、見たとおりに入れると送れなかった）。形は裏方（normalizePairCode）で確かめる。
 */
const PAIR_INPUT = '<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9０-９ 　\\-－]*" maxlength="16" required>'

/** 英語でないページには、英語の短い文も添える（言葉を取り違えて出したときのため）。 */
const also = (lang, key, vars) => (own(lang) === EN ? '' : `<p lang="en"><small>${words(EN, vars)(key)}</small></p>\n`)

/**
 * 鍵が合わないときに画面を開いた人への案内と、ペアリングコードを入れる小さな欄。
 *   - iOS のホーム画面アプリは Safari と保存場所（Cookie）が別なので、QR を開き直しても入れない。ペアリングコードで入ってもらう。
 *   - ただの HTML のフォーム（POST /api/pair に同じ場所から送る）。入れた文字は画面に戻さない（notice は決まった文だけ）。
 */
export function pairPage(notice, lang, vars) {
  const w = words(lang, vars)
  const msg = NOTICES.includes(notice) ? `<p class="ng" role="alert">${w(notice)}</p>\n` : ''
  return `<!doctype html>
<html lang="${own(lang)}"><head><meta charset="utf-8">${PAGE_HEAD}<title>${w('title')}</title>
<style>${PAIR_PAGE_CSS}</style></head>
<body><h1>${w('title')}</h1>
${msg}<p>${w('why')}</p>
<p>${w('qr')}</p>
<p>${w('icon')}</p>
<p>${w('again')}</p>
<form method="post" action="/api/pair" autocomplete="off">
<h2>${w('form')}</h2>
<label for="code">${w('label')}</label>
${PAIR_INPUT}
<button type="submit">${w('submit')}</button>
<p><small>${w('note')}</small></p>
</form>
${also(lang, 'short', vars)}</body></html>
`
}

/**
 * ブラウザで画面を開いたのに Host が許されていない（'host'）・公開（Funnel）経由だった（'funnel'）ときの案内。
 *   API や道具（Accept に text/html が無い）には今までどおり JSON を返す。
 */
export function blockedPage(kind, lang) {
  const w = words(lang)
  return `<!doctype html>
<html lang="${own(lang)}"><head><meta charset="utf-8">${PAGE_HEAD}<title>${w(`${kind}Title`)}</title>
<style>${PAGE_CSS}</style></head>
<body><h1>${w(`${kind}Title`)}</h1>
<p>${w(`${kind}1`)}</p>
<p>${w(`${kind}2`)}</p>
${also(lang, `${kind}Short`)}</body></html>
`
}
