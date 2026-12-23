' Chabad Display — Roku renderer. Mirrors web/app.js; every string comes pre-formatted in the feed.

sub init()
    m.top.backgroundColor = "0x071226FF"
    m.top.backgroundUri = ""

    info = CreateObject("roAppInfo")
    ' Which display server to show: saved on first launch, or pre-filled in the manifest (display_url).
    m.reg = CreateObject("roRegistrySection", "chabaddisplay")
    m.base = ""
    if m.reg.Exists("base") then m.base = m.reg.Read("base")
    if m.base = "" then m.base = normalizeBase(info.GetValue("display_url"))
    m.feedUrl = ""
    if m.base <> "" then m.feedUrl = m.base + "api/feed.json"
    m.hebReverse = info.GetValue("hebrew_reverse").Trim() = "1"

    m.stage = m.top.FindNode("stage")
    m.portrait = m.top.FindNode("portrait")
    m.rotator = m.top.FindNode("rotator")
    m.rotBg = m.top.FindNode("rotBg")
    m.rotBody = m.top.FindNode("rotBody")
    m.rotDots = m.top.FindNode("rotDots")
    m.fadeOut = m.top.FindNode("fadeOut")
    m.fadeIn = m.top.FindNode("fadeIn")

    m.feed = invalid
    m.skew = 0
    m.lastOk = 0
    m.lastMinute = -1
    m.panels = []
    m.pIndex = 0
    m.pOffset = 0
    m.nextOffset = 0
    m.rotStarted = false
    m.rotH = 408
    m.bottomY = 576
    m.rotX = 1152
    m.rotW = 712
    m.pkgPortrait = false

    fs = CreateObject("roFileSystem")
    if fs.Exists("pkg:/images/rebbe.jpg")
        m.portrait.uri = "pkg:/images/rebbe.jpg"
        m.pkgPortrait = true
    end if

    m.top.FindNode("clockTimer").ObserveField("fire", "onClock")
    m.top.FindNode("feedTimer").ObserveField("fire", "fetchFeed")
    m.top.FindNode("slideTimer").ObserveField("fire", "onSlide")
    m.top.FindNode("nudgeTimer").ObserveField("fire", "onNudge")
    m.fadeOut.ObserveField("state", "onFadedOut")

    ' Older versions kept the feed in the registry, which is too small for it.
    if m.reg.Exists("feed")
        m.reg.Delete("feed")
        m.reg.Flush()
    end if
    ' Last good feed and the two-week look-ahead, so the screen keeps going without the server.
    m.live = invalid
    m.ahead = invalid
    m.shownKey = ""
    if m.base <> ""
        m.live = readCache("feed.json")
        m.ahead = readCache("ahead.json")
        chooseFeed(true)
    end if

    m.top.FindNode("aheadTimer").ObserveField("fire", "fetchAhead")
    m.top.FindNode("aheadTimer").control = "start"
    m.top.setFocus(true)
    if m.base = ""
        showSetup("")
    else
        fetchFeed()
        fetchAhead()
    end if
    m.top.FindNode("clockTimer").control = "start"
    m.top.FindNode("feedTimer").control = "start"
    m.top.FindNode("nudgeTimer").control = "start"
    onClock()
end sub

'  ---------- first-run setup: which display server this Roku shows ----------

' "TV.MyShul.org/api/feed.json" -> "https://tv.myshul.org/"
function normalizeBase(text as dynamic) as string
    if text = invalid then return ""
    s = text.Trim()
    s = CreateObject("roRegex", "\s+", "").ReplaceAll(s, "")
    if s = "" then return ""
    if not CreateObject("roRegex", "^https?://", "i").IsMatch(s) then s = "https://" + s
    s = CreateObject("roRegex", "[?#].*$", "").Replace(s, "")
    s = CreateObject("roRegex", "/(api/[^/]*|index\.html|admin/?)$", "i").Replace(s, "")
    parts = CreateObject("roRegex", "^(https?://[^/]+)(.*)$", "i").Match(s)
    if parts.Count() = 3 then s = LCase(parts[1]) + parts[2]
    if Right(s, 1) <> "/" then s = s + "/"
    return s
end function

function hostOf(u as string) as string
    s = CreateObject("roRegex", "^https?://", "i").Replace(u, "")
    if Right(s, 1) = "/" then s = Left(s, Len(s) - 1)
    return s
end function

sub showSetup(note as string)
    if m.setupDlg <> invalid then return
    m.top.FindNode("setupHint").visible = false
    dlg = CreateObject("roSGNode", "StandardKeyboardDialog")
    dlg.title = "Connect this Roku"
    dlg.message = ["Type your display's web address, for example tv.yourorg.org. Your administrator can tell you what it is.", note]
    dlg.buttons = ["Connect", "Cancel"]
    if m.base <> "" then dlg.text = hostOf(m.base)
    dlg.ObserveField("buttonSelected", "onSetupButton")
    dlg.ObserveField("wasClosed", "onSetupClosed")
    m.setupDlg = dlg
    m.top.dialog = dlg
end sub

sub onSetupButton()
    dlg = m.setupDlg
    if dlg = invalid then return
    if dlg.buttonSelected <> 0
        dlg.close = true
        return
    end if
    if m.checkTask <> invalid then return
    typed = dlg.text
    m.candidate = normalizeBase(typed)
    if m.candidate = ""
        dlg.message = ["Please type the address first.", ""]
        return
    end if
    m.typedScheme = CreateObject("roRegex", "^\s*https?://", "i").IsMatch(typed)
    dlg.message = ["Checking " + hostOf(m.candidate) + "...", ""]
    startCheck()
end sub

' Fetches the candidate's feed; success both proves it is a display server and fills the screen.
sub startCheck()
    m.checkTask = CreateObject("roSGNode", "FeedTask")
    m.checkTask.url = m.candidate + "api/feed.json"
    m.checkTask.cacheFile = "feed.json"
    m.checkTask.ObserveField("result", "onCheckResult")
    m.checkTask.ObserveField("error", "onCheckError")
    m.checkTask.control = "RUN"
end sub

sub onCheckResult()
    f = ParseJson(m.checkTask.result)
    if f = invalid or f.zmanim = invalid
        onCheckFailed("notdisplay")
        return
    end if
    m.checkTask = invalid
    if m.candidate <> m.base
        ' A different display: drop the old one's saved look-ahead.
        DeleteFile("cachefs:/ahead.json")
        DeleteFile("tmp:/ahead.json")
        m.ahead = invalid
    end if
    m.base = m.candidate
    m.feedUrl = m.base + "api/feed.json"
    m.reg.Write("base", m.base)
    m.reg.Flush()
    gen = isoToSec(f.generatedAt)
    if gen > 0 then m.skew = gen - deviceSec()
    m.lastOk = deviceSec()
    m.live = f
    chooseFeed(true)
    fetchAhead()
    if m.setupDlg <> invalid then m.setupDlg.close = true
end sub

sub onCheckError()
    err = m.checkTask.error
    reason = "unreachable"
    if Left(err, 5) = "HTTP " and err <> "HTTP -1" and Val(Mid(err, 6)) > 0 then reason = "notdisplay"
    if err = "bad JSON" then reason = "notdisplay"
    onCheckFailed(reason)
end sub

sub onCheckFailed(reason as string)
    m.checkTask = invalid
    ' A server on the local network may not have HTTPS; try plain HTTP if no scheme was typed.
    if reason = "unreachable" and not m.typedScheme and Left(m.candidate, 8) = "https://"
        m.candidate = "http://" + Mid(m.candidate, 9)
        startCheck()
        return
    end if
    if m.setupDlg = invalid then return
    if reason = "notdisplay"
        m.setupDlg.message = [hostOf(m.candidate) + " is a website, but not a display. Check the address with your administrator.", ""]
    else
        m.setupDlg.message = ["Could not reach " + hostOf(m.candidate) + ". Check the spelling and the Roku's internet connection.", ""]
    end if
end sub

sub onSetupClosed()
    m.setupDlg = invalid
    m.top.setFocus(true)
    m.top.FindNode("setupHint").visible = (m.base = "")
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "options"
        showSetup("")
        return true
    end if
    if key = "OK" and m.base = ""
        showSetup("")
        return true
    end if
    return false
end function

' ---------- feed ----------
sub fetchFeed()
    if m.feedUrl = "" then return
    m.task = CreateObject("roSGNode", "FeedTask")
    m.task.url = m.feedUrl
    m.task.cacheFile = "feed.json"
    m.task.ObserveField("result", "onFeedResult")
    m.task.control = "RUN"
end sub

sub onFeedResult()
    body = m.task.result
    if body = invalid or body = "" then return
    f = ParseJson(body)
    if f = invalid then return
    if f.zmanim = invalid then return
    gen = isoToSec(f.generatedAt)
    if gen > 0 then m.skew = gen - deviceSec()
    m.lastOk = deviceSec()
    m.live = f
    chooseFeed(true)
end sub

sub fetchAhead()
    if m.base = "" then return
    m.aheadTask = CreateObject("roSGNode", "FeedTask")
    m.aheadTask.url = m.base + "api/ahead.json"
    m.aheadTask.cacheFile = "ahead.json"
    m.aheadTask.ObserveField("result", "onAheadResult")
    m.aheadTask.control = "RUN"
end sub

sub onAheadResult()
    a = ParseJson(m.aheadTask.result)
    if a = invalid or a.steps = invalid or a.steps.Count() = 0 then return
    m.ahead = a
    chooseFeed(false)
end sub

function readCache(name as string) as dynamic
    for each dir in ["cachefs:/", "tmp:/"]
        body = ReadAsciiFile(dir + name)
        if body <> ""
            v = ParseJson(body)
            if v <> invalid then return v
        end if
    end for
    return invalid
end function

' The look-ahead step at index i, rebuilt as a complete feed.
function stepFeed(i as integer) as object
    a = m.ahead
    s = a.steps[i]
    f = {}
    for each k in a.base
        f[k] = a.base[k]
    end for
    for each k in s
        if LCase(k) <> "events" and LCase(k) <> "from" then f[k] = a.parts[s[k]]
    end for
    evs = []
    for each row in s.events
        src = a.events[row[0]]
        if src <> invalid
            e = {}
            for each k in src
                e[k] = src[k]
            end for
            e.when = row[1]
            e.days = row[2]
            evs.Push(e)
        end if
    end for
    f.events = evs
    f.generatedAt = s["from"]
    return f
end function

' Show the live feed while it is current; once the clock passes a change the server hasn't sent
' yet (midnight, sunset, Havdalah...), show the matching look-ahead step. True if it redrew.
function chooseFeed(force as boolean) as boolean
    t = nowSec()
    pick = m.live
    key = ""
    if m.live <> invalid then key = "live:" + toStr(m.live.generatedAt)
    if m.ahead <> invalid and m.ahead.steps <> invalid
        i = -1
        n = m.ahead.steps.Count()
        for j = 0 to n - 1
            if isoToSec(m.ahead.steps[j]["from"]) <= t
                i = j
            else
                exit for
            end if
        end for
        if i >= 0
            useStep = (m.live = invalid)
            if not useStep then useStep = isoToSec(m.ahead.steps[i]["from"]) > isoToSec(m.live.generatedAt)
            if useStep
                pick = stepFeed(i)
                key = "ahead:" + toStr(m.ahead.generatedAt) + ":" + i.ToStr()
            end if
        end if
    end if
    if pick = invalid then return false
    if key = m.shownKey and not force then return false
    m.shownKey = key
    applyFeed(pick)
    return true
end function

function nowSec() as integer
    return deviceSec() + m.skew
end function

' Seconds shifted so that roDateTime's UTC fields read as the display location's wall clock.
function wallSec(s as integer) as integer
    off = 0
    if m.feed <> invalid then off = num(m.feed.utcOffsetMinutes, 0)
    return s + off * 60
end function

function countdown(iso as dynamic) as string
    target = isoToSec(iso)
    t = nowSec()
    if target < 0 or target <= t then return ""
    dayDiff = wallSec(target) \ 86400 - wallSec(t) \ 86400
    if dayDiff = 1 then return "tomorrow"
    if dayDiff > 1 then return "in " + dayDiff.ToStr() + " days"
    mins = Int((target - t) / 60 + 0.5)
    if mins < 60 then return "in " + mins.ToStr() + " min"
    hr = Int(mins / 60)
    remMin = mins mod 60
    out = "in " + hr.ToStr() + " hr"
    if remMin > 0 then out = out + " " + remMin.ToStr() + " min"
    return out
end function

function heb(s as dynamic) as string
    t = toStr(s)
    if m.hebReverse then return reverseText(t)
    return t
end function

sub applyFeed(f as object)
    first = (m.feed = invalid)
    m.feed = f
    m.lastMinute = -1
    renderStatic()
    renderShabbat()
    renderNotices()
    renderZmanim()
    renderStudy()
    m.panels = buildPanels()
    if first or not m.rotStarted
        startRotator()
    else if m.pIndex >= m.panels.Count()
        m.pIndex = 0
        m.pOffset = 0
    end if
    onClock()
end sub

' ---------- clock ----------
sub onClock()
    t = nowSec()
    d = CreateObject("roDateTime")
    d.FromSeconds(wallSec(t))
    mins = d.GetMinutes()
    if mins <> m.lastMinute
        m.lastMinute = mins
        hr = d.GetHours()
        h12 = hr mod 12
        if h12 = 0 then h12 = 12
        mm = mins.ToStr()
        if mins < 10 then mm = "0" + mm
        clock = m.top.FindNode("clock")
        clock.text = h12.ToStr() + ":" + mm
        ampm = m.top.FindNode("ampm")
        if hr < 12 then ampm.text = "AM" else ampm.text = "PM"
        ampm.translation = [664 + textWidth(clock) + 14, 124]
        if not chooseFeed(false) and m.feed <> invalid
            renderZmanim()
            renderShabbat()
        end if
    end if
    stale = (m.lastOk = 0) or (deviceSec() - m.lastOk > 900)
    st = m.top.FindNode("status")
    if stale and m.feed <> invalid then st.color = "0xC96A4AFF" else st.color = "0x00000000"
end sub

sub onNudge()
    x = Rnd(9) - 5
    y = Rnd(9) - 5
    m.stage.translation = [x, y]
end sub

' ---------- static parts ----------
sub renderStatic()
    f = m.feed
    p = assoc(f.portrait)
    m.top.FindNode("cap1").text = toStr(p.caption)
    m.top.FindNode("cap2").text = UCase(toStr(p.subcaption))
    if not m.pkgPortrait
        img = toStr(p.image)
        if img <> ""
            if Left(img, 4) <> "http"
                if Left(img, 1) = "/" then img = Mid(img, 2)
                img = origin(m.feedUrl) + "/" + img
            end if
            if m.portrait.uri <> img then m.portrait.uri = img
        end if
    end if
    org = assoc(f.org)
    m.top.FindNode("orgName").text = toStr(org.name)
    m.top.FindNode("orgWeb").text = toStr(org.website)

    today = assoc(f.today)
    m.top.FindNode("greg").text = toStr(today.gregorian)
    hebEn = toStr(today.hebrew)
    if isTrue(today.afterSunset) then hebEn = hebEn + "  " + Chr(183) + "  from sunset"
    m.top.FindNode("hebEn").text = hebEn
    m.top.FindNode("hebHe").text = heb(today.hebrewHe)

    ' footer, centred like the web page
    loc = assoc(f.location)
    fl = m.top.FindNode("footLeft")
    fr = m.top.FindNode("footRight")
    fl.text = "Zmanim for " + toStr(loc.name)
    fr.text = toStr(org.tagline)
    wl = textWidth(fl)
    wr = textWidth(fr)
    total = wl + 16 + 20 + 16 + wr
    x = (1920 - total) / 2
    fl.translation = [x, 8]
    m.top.FindNode("footStar").translation = [x + wl + 16, 11]
    fr.translation = [x + wl + 52, 8]
end sub

' ---------- Shabbat card ----------
function timeCell(parent as object, x as float, w as float, label as string, t as string, dayText as string, iso as dynamic) as object
    g = parent.CreateChild("Group")
    g.translation = [x, 0]
    mkLabel(g, UCase(label), FONT_SEMI(), 19, C_GOLD(), 0, 0, w, "center")
    parts = splitTime(t)
    tm = mkLabel(g, parts[0], FONT_REG(), 72, C_INK(), 0, 22)
    sm = mkLabel(g, parts[1], FONT_REG(), 28, C_MUTED(), 0, 60)
    tw = textWidth(tm)
    sw = textWidth(sm)
    gap = 6
    if parts[1] = "" then gap = 0
    leftX = (w - tw - gap - sw) / 2
    tm.translation = [leftX, 22]
    sm.translation = [leftX + tw + gap, 62]
    mkLabel(g, dayText, FONT_REG(), 21, C_MUTED(), 0, 112, w, "center")
    cd = ""
    if iso <> invalid then cd = countdown(iso)
    if cd <> "" then mkLabel(g, cd, FONT_REG(), 18, C_GOLD(), 0, 140, w, "center")
    return g
end function

sub renderShabbat()
    s = m.feed.shabbat
    card = m.top.FindNode("shabbat")
    if s = invalid
        card.visible = false
        return
    end if
    card.visible = true
    t = nowSec()
    candles = arr(s.candles)
    inProgress = candles.Count() > 0 and isoToSec(candles[0].iso) <= t
    endLabel = toStr(s.endLabel)
    greeting = "Shabbat Shalom"
    if Instr(1, LCase(endLabel), "shabbos") > 0 then greeting = "Good Shabbos"
    if isTrue(s.isYomTov) then greeting = "Chag Sameach"
    kicker = "Coming up"
    if candles.Count() > 0 then kicker = kicker + " " + Chr(183) + " " + toStr(candles[0].longDay)
    if inProgress then kicker = greeting

    times = m.top.FindNode("shTimes")
    clearChildren(times)
    cells = []
    nextCandle = invalid
    for each c in candles
        if isoToSec(c.iso) > t
            nextCandle = c
            exit for
        end if
    end for
    if nextCandle <> invalid then cells.Push({ label: "Candle lighting", time: toStr(nextCandle.time), day: toStr(nextCandle.day), iso: nextCandle.iso })
    hav = assoc(s.havdalah)
    havIso = invalid
    if inProgress then havIso = hav.iso
    cells.Push({ label: endLabel, time: toStr(hav.time), day: toStr(hav.day), iso: havIso })

    cellW = 270
    x0 = 1200 - 40 - cells.Count() * cellW
    tallest = 0
    for i = 0 to cells.Count() - 1
        c = cells[i]
        timeCell(times, x0 + i * cellW, cellW, c.label, c.time, c.day, c.iso)
        h = 136
        if c.iso <> invalid and countdown(c.iso) <> "" then h = 164
        if h > tallest then tallest = h
        if i > 0 then mkRect(times, "0xD8B46E38", x0 + i * cellW, 0, 1, 150)
    end for
    times.translation = [0, (196 - tallest) / 2]
    for i = 1 to times.GetChildCount() - 1
        node = times.GetChild(i)
        if node.subtype() = "Rectangle" then node.height = tallest
    end for

    ' title block, vertically centred in the remaining width
    headW = x0 - 40 - 20
    k = m.top.FindNode("shKicker")
    k.text = UCase(kicker)
    title = m.top.FindNode("shTitle")
    title.width = headW
    title.text = toStr(s.title)
    if inProgress then title.color = C_GOLD_HI() else title.color = C_INK()
    he = m.top.FindNode("shHe")
    he.text = heb(s.titleHe)
    subt = m.top.FindNode("shSubtitle")
    subt.text = toStr(s.subtitle)
    hw = 0
    if he.text <> "" then hw = textWidth(he) + 16
    subt.translation = [hw, 8]
    he.translation = [0, 0]

    ' services inline after the parsha name: | TITLE time
    svc = m.top.FindNode("shServices")
    clearChildren(svc)
    sx = hw
    if subt.text <> "" then sx = hw + textWidth(subt)
    sx = sx + 4
    anyShown = he.text <> "" or subt.text <> ""
    for each sv in arr(s.services)
        si = isoToSec(sv.iso)
        ' hide a service three hours after it starts
        if si <= 0 or si + 3 * 3600 >= t
            if anyShown
                mkRect(svc, "0xD8B46E38", sx + 18, 11, 1, 22)
                sx = sx + 37
            end if
            st = mkLabel(svc, UCase(toStr(sv.title)), FONT_SEMI(), 18, C_GOLD(), sx, 13)
            sx = sx + textWidth(st) + 10
            tl = mkLabel(svc, toStr(sv.time), FONT_REG(), 23, C_INK(), sx, 8)
            sx = sx + textWidth(tl)
            anyShown = true
        end if
    end for

    th = title.boundingRect().height
    hasSub = he.text <> "" or subt.text <> "" or svc.GetChildCount() > 0
    total = 24 + 6 + th
    if hasSub then total = total + 6 + 42
    topY = (196 - total) / 2
    k.translation = [0, 0]
    title.translation = [0, 30]
    m.top.FindNode("shSub").translation = [0, 30 + th + 6]
    m.top.FindNode("shSub").visible = hasSub
    m.top.FindNode("shHead").translation = [40, topY]
end sub

' ---------- notices, zmanim and vertical flow ----------
sub renderNotices()
    holder = m.top.FindNode("notices")
    clearChildren(holder)
    list = arr(m.feed.notices)
    x = 0
    shown = 0
    for each n in list
        if shown >= 3 then exit for
        g = holder.CreateChild("Group")
        bg = mkPoster(g, "pkg:/images/pill.9.png", 0, 0, 100, 44)
        a = mkLabel(g, toStr(n.text), FONT_REG(), 22, C_GOLD_HI(), 20, 9)
        w = 20 + textWidth(a)
        if toStr(n.time) <> ""
            b = mkLabel(g, toStr(n.day) + " " + Chr(183) + " " + toStr(n.time), FONT_SEMI(), 22, C_INK(), w + 8, 9)
            w = w + 8 + textWidth(b)
        end if
        bg.width = w + 20
        g.translation = [x, 0]
        x = x + w + 20 + 12
        shown = shown + 1
    end for
    zy = 440
    if shown > 0 then zy = 436 + 44 + 18
    m.top.FindNode("zmanim").translation = [664, zy]
    m.bottomY = zy + 118 + 18
    m.rotH = 984 - m.bottomY
    m.top.FindNode("study").translation = [664, m.bottomY]
    m.top.FindNode("studyBg").height = m.rotH
    m.rotBg.height = m.rotH
    wide = false
    if m.panels.Count() > 0 and m.pIndex < m.panels.Count() then wide = isTrue(m.panels[m.pIndex].wide)
    layoutBottom(wide)
end sub

' Study card on the left, rotator on the right; wide slides hide the card and span the full width.
sub layoutBottom(wide as boolean)
    hasStudy = m.feed <> invalid and arr(m.feed.learning).Count() > 0
    showStudy = hasStudy and not wide
    m.top.FindNode("study").visible = showStudy
    if showStudy
        m.rotX = 664 + 470 + 18
    else
        m.rotX = 664
    end if
    m.rotW = 1864 - m.rotX
    m.rotator.translation = [m.rotX, m.bottomY]
    m.rotBg.width = m.rotW
end sub

sub renderStudy()
    holder = m.top.FindNode("studyList")
    clearChildren(holder)
    list = arr(m.feed.learning)
    rowH = 44
    maxY = m.rotH - 70 - 14
    y = 0
    for i = 0 to list.Count() - 1
        if y + rowH > maxY then exit for
        l = list[i]
        if i > 0 then mkRect(holder, "0xFFFFFF0F", 0, y, 414, 1)
        short = toStr(l.short)
        if short = "" then short = toStr(l.label)
        mkLabel(holder, UCase(short), FONT_SEMI(), 15, C_GOLD(), 0, y + 14, 128)
        mkLabel(holder, toStr(l.value), FONT_REG(), 23, C_INK(), 128, y + 7, 286)
        y = y + rowH
    end for
end sub

sub renderZmanim()
    holder = m.top.FindNode("zmanim")
    clearChildren(holder)
    t = nowSec()
    nextFound = false
    list = arr(m.feed.zmanim)
    w = 141
    for i = 0 to list.Count() - 1
        z = list[i]
        s = isoToSec(z.iso)
        isPast = s > 0 and s < t
        isNext = false
        if not isPast and not nextFound and s > 0
            isNext = true
            nextFound = true
        end if
        g = holder.CreateChild("Group")
        g.translation = [i * (w + 10), 0]
        cellW = w
        if i = list.Count() - 1 then cellW = 1200 - i * (w + 10)
        bgUri = "pkg:/images/zman.9.png"
        if isNext then bgUri = "pkg:/images/zman_next.9.png"
        mkPoster(g, bgUri, 0, 0, cellW, 118)
        mkLabel(g, heb(z.he), FONT_HE(), 22, C_GOLD(), 0, 12, cellW, "center")
        mkLabel(g, UCase(toStr(z.label)), FONT_REG(), 14, C_MUTED(), 2, 46, cellW - 4, "center")
        timeColor = C_INK()
        if isNext then timeColor = C_GOLD_HI()
        mkLabel(g, toStr(z.time), FONT_REG(), 30, timeColor, 0, 68, cellW, "center")
        if isPast then g.opacity = 0.42
    end for
end sub

' ---------- rotating panel ----------
function buildPanels() as object
    f = m.feed
    out = []
    slides = assoc(f.slides)
    order = arr(slides.order)
    if order.Count() = 0 then order = ["events", "hayomyom", "chabad", "holidays", "announcements"]
    hyText = ""
    if type(f.hayomYom) = "roAssociativeArray" then hyText = toStr(f.hayomYom.text)
    for each k in order
        if k = "events" and arr(f.events).Count() > 0
            rows = []
            for each e in f.events
                subline = toStr(e.time)
                if toStr(e.location) <> "" then subline = subline + "  " + Chr(183) + "  " + toStr(e.location)
                rows.Push({ day: toStr(e.day), title: toStr(e.title), subline: subline, he: "", when: toStr(e.when), hot: num(e.days, 99) <= 1 })
            end for
            out.Push({ title: "Upcoming Events", kind: "rows", items: rows })
        else if k = "hayomyom" and hyText <> ""
            out.Push({ title: toStr(f.hayomYom.title), kind: "text", text: hyText, source: toStr(f.hayomYom.source), sentences: splitSentences(hyText), wide: true, items: [] })
        else if k = "learning" and arr(f.learning).Count() > 0
            out.Push({ title: "Today" + Chr(8217) + "s Study " + Chr(183) + " Chitas & Rambam", kind: "grid", items: f.learning })
        else if k = "chabad" and arr(f.chabad).Count() > 0
            rows = []
            for each c in f.chabad
                rows.Push({ day: toStr(c.date), title: toStr(c.title), subline: toStr(c.hebrewDate) + "  " + Chr(183) + "  " + toStr(c.note), he: toStr(c.he), when: toStr(c.when), hot: num(c.days, 99) <= 1 })
            end for
            out.Push({ title: "Chassidic Calendar", kind: "rows", items: rows })
        else if k = "holidays" and arr(f.holidays).Count() > 0
            rows = []
            for each h in f.holidays
                rows.Push({ day: toStr(h.date), title: toStr(h.title), subline: toStr(h.hebrewDate), he: toStr(h.he), when: toStr(h.when), hot: num(h.days, 99) <= 1 })
            end for
            out.Push({ title: "Holidays Ahead", kind: "rows", items: rows })
        else if k = "announcements" and arr(f.announcements).Count() > 0
            for each a in f.announcements
                heading = toStr(a.heading)
                if heading = "" then heading = "Announcements"
                out.Push({ title: heading, kind: "announce", items: [a], wide: true })
            end for
        else if k = "quotes" and arr(f.quotes).Count() > 0
            qs = f.quotes
            q = qs[(wallSec(nowSec()) \ 86400) mod qs.Count()]
            heading = toStr(q.heading)
            if heading = "" then heading = "A Thought for Today"
            out.Push({ title: heading, kind: "quote", items: [q], wide: true })
        end if
    end for
    if out.Count() = 0
        name = ""
        if f.org <> invalid then name = toStr(f.org.name)
        out.Push({ title: name, kind: "empty", items: [] })
    end if
    return out
end function

sub startRotator()
    m.rotStarted = true
    secs = 15
    slides = assoc(m.feed.slides)
    if slides.seconds <> invalid then secs = num(slides.seconds, 15)
    timer = m.top.FindNode("slideTimer")
    timer.duration = secs
    m.pIndex = 0
    m.pOffset = 0
    showPanel()
    timer.control = "start"
end sub

sub onSlide()
    m.fadeOut.control = "start"
end sub

sub onFadedOut()
    if m.fadeOut.state <> "stopped" then return
    if m.nextOffset > 0
        m.pOffset = m.nextOffset
    else
        m.pIndex = m.pIndex + 1
        if m.pIndex >= m.panels.Count() then m.pIndex = 0
        m.pOffset = 0
        if m.pIndex = 0 then m.panels = buildPanels()
    end if
    showPanel()
    m.fadeIn.control = "start"
end sub

sub showPanel()
    if m.panels.Count() = 0 then return
    if m.pIndex >= m.panels.Count() then m.pIndex = 0
    p = m.panels[m.pIndex]
    m.top.FindNode("rotTitle").text = p.title
    body = m.rotBody
    clearChildren(body)
    body.opacity = 1
    m.nextOffset = 0
    layoutBottom(isTrue(p.wide))
    bodyW = m.rotW - 64
    avail = m.rotH - 80 - 20

    if p.kind = "text"
        fillText(p, body, bodyW, avail)
    else if p.kind = "rows"
        rowH = 82
        perPage = Int(avail / rowH)
        if perPage < 1 then perPage = 1
        last = m.pOffset + perPage - 1
        if last > p.items.Count() - 1 then last = p.items.Count() - 1
        y = 0
        for i = m.pOffset to last
            drawRow(body, p.items[i], y, bodyW, i = m.pOffset)
            y = y + rowH
        end for
        if last < p.items.Count() - 1 then m.nextOffset = last + 1
    else if p.kind = "grid"
        colW = bodyW / 3
        for i = 0 to p.items.Count() - 1
            l = p.items[i]
            cx = (i mod 3) * colW
            cy = Int(i / 3) * 92
            if cy + 80 > avail then exit for
            lab = mkLabel(body, UCase(toStr(l.label)), FONT_SEMI(), 17, C_GOLD(), cx, cy + 12)
            mkLabel(body, heb(l.he), FONT_HE(), 21, C_GOLD_DIM(), cx + textWidth(lab) + 10, cy + 7)
            mkLabel(body, toStr(l.value), FONT_REG(), 26, C_INK(), cx, cy + 40, colW - 24)
        end for
    else if p.kind = "announce"
        a = p.items[0]
        y = 0
        if toStr(a.title) <> ""
            mkLabel(body, toStr(a.title), FONT_SERIF(), 50, C_INK(), 0, 0, bodyW)
            y = 66
        end if
        if toStr(a.body) <> ""
            b = mkLabel(body, toStr(a.body), FONT_REG(), 34, C_INK(), 0, y, bodyW)
            b.wrap = true
            b.maxLines = Int((avail - y) / 46)
        end if
    else if p.kind = "quote"
        q = p.items[0]
        ql = mkLabel(body, Chr(8220) + toStr(q.text) + Chr(8221), FONT_SERIF(), 44, C_INK(), 0, 0, bodyW)
        ql.wrap = true
        ql.maxLines = Int((avail - 40) / 58)
        if toStr(q.source) <> ""
            mkLabel(body, Chr(8212) + " " + toStr(q.source), FONT_REG(), 22, C_GOLD(), 0, ql.boundingRect().height + 14)
        end if
    else
        mkLabel(body, "Nothing scheduled.", FONT_REG(), 26, C_MUTED(), 0, 30)
    end if

    ' page dots, right-aligned
    dots = m.rotDots
    clearChildren(dots)
    n = m.panels.Count()
    width = (n - 1) * 20 + 34
    x = m.rotW - 32 - width
    for d = 0 to n - 1
        w = 10
        uri = "pkg:/images/dot.9.png"
        if d = m.pIndex
            w = 34
            uri = "pkg:/images/dot_on.9.png"
        end if
        mkPoster(dots, uri, x, 40, w, 10)
        x = x + w + 10
    end for
end sub

sub drawRow(parent as object, r as object, y as float, w as float, isFirst as boolean)
    g = parent.CreateChild("Group")
    g.translation = [0, y]
    if not isFirst then mkRect(g, "0xFFFFFF0F", 0, 0, w, 1)

    ' date box: "TUE · DEC" over the day number
    dow = ""
    dnum = ""
    parts = r.day.Split(" ")
    if parts.Count() >= 3
        dow = UCase(parts[0].Replace(",", "")) + " " + Chr(183) + " " + UCase(parts[1])
        dnum = parts[2]
    end if
    mkLabel(g, dow, FONT_SEMI(), 16, C_GOLD(), 0, 14, 118, "center")
    mkLabel(g, dnum, FONT_REG(), 34, C_INK(), 0, 34, 118, "center")

    rightX = w
    if r.when <> ""
        chipText = mkLabel(g, r.when, FONT_REG(), 18, C_GOLD_HI(), 0, 0)
        cw = textWidth(chipText) + 32
        uri = "pkg:/images/chip.9.png"
        if r.hot
            uri = "pkg:/images/chip_hot.9.png"
            chipText.font = mkFont(FONT_SEMI(), 18)
            chipText.color = C_DARK()
            cw = textWidth(chipText) + 32
        end if
        chip = mkPoster(g, uri, w - cw, 24, cw, 34)
        ' keep the text above its background
        g.RemoveChild(chipText)
        g.AppendChild(chipText)
        chipText.translation = [w - cw + 16, 30]
        rightX = w - cw - 16
        chip.id = "chip"
    end if
    if r.he <> ""
        heL = mkLabel(g, heb(r.he), FONT_HE(), 30, C_GOLD_HI(), 0, 20)
        hw = textWidth(heL)
        heL.translation = [rightX - hw, 20]
        rightX = rightX - hw - 24
    end if
    mainX = 136
    mkLabel(g, r.title, FONT_REG(), 27, C_INK(), mainX, 9, rightX - mainX)
    if r.subline <> "" then mkLabel(g, r.subline, FONT_REG(), 20, C_MUTED(), mainX, 48, rightX - mainX)
end sub

' Long text (Hayom Yom): the largest size that fits; if even 27px overflows, page by sentences.
sub fillText(p as object, body as object, bodyW as float, avail as float)
    sentences = p.sentences
    start = m.pOffset
    n = sentences.Count()
    srcH = 0
    if p.source <> "" then srcH = 34
    sizes = [40, 37, 34, 31, 29, 27, 25]
    lbl = mkLabel(body, "", FONT_SERIF(), 40, C_INK(), 0, 0, bodyW)
    lbl.wrap = true
    lbl.maxLines = 40
    for each size in sizes
        setLongText(lbl, sentences, start, n, size)
        if lbl.boundingRect().height + srcH <= avail
            if p.source <> "" then mkLabel(body, p.source, FONT_REG(), 18, C_GOLD(), 0, lbl.boundingRect().height + 10)
            m.nextOffset = 0
            return
        end if
    end for
    ' page at 27px without the source line
    finish = start + 1
    while finish < n
        setLongText(lbl, sentences, start, finish + 1, 27)
        if lbl.boundingRect().height > avail then exit while
        finish = finish + 1
    end while
    setLongText(lbl, sentences, start, finish, 27)
    m.nextOffset = 0
    if finish < n then m.nextOffset = finish
end sub

sub setLongText(lbl as object, sentences as object, from as integer, upto as integer, size as integer)
    t = ""
    for i = from to upto - 1
        t = t + sentences[i]
    end for
    t = t.Trim()
    if from > 0 then t = Chr(8230) + " " + t
    if upto < sentences.Count() then t = t + " " + Chr(8230)
    lbl.font = mkFont(FONT_SERIF(), size)
    lbl.lineSpacing = Int(size * 0.12)
    lbl.text = t
end sub
