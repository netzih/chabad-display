' Shared helpers for MainScene: node builders, time maths, text.

function FONT_LIGHT() as string
    return "pkg:/fonts/Figtree-Light.ttf"
end function
function FONT_REG() as string
    return "pkg:/fonts/Figtree-Regular.ttf"
end function
function FONT_SEMI() as string
    return "pkg:/fonts/Figtree-SemiBold.ttf"
end function
function FONT_SERIF() as string
    return "pkg:/fonts/CormorantGaramond-SemiBold.ttf"
end function
function FONT_HE() as string
    return "pkg:/fonts/FrankRuhlLibre-Medium.ttf"
end function
function FONT_HE_BOLD() as string
    return "pkg:/fonts/FrankRuhlLibre-Bold.ttf"
end function

' Colours (0xRRGGBBAA)
function C_INK() as string
    return "0xF4EDE0FF"
end function
function C_MUTED() as string
    return "0x9EABC4FF"
end function
function C_GOLD() as string
    return "0xD8B46EFF"
end function
function C_GOLD_HI() as string
    return "0xF0D59CFF"
end function
function C_GOLD_DIM() as string
    return "0x9C7F4CFF"
end function
function C_DARK() as string
    return "0x1A1408FF"
end function

function mkFont(uri as string, size as integer) as object
    f = CreateObject("roSGNode", "Font")
    f.uri = uri
    f.size = size
    return f
end function

' A Label; width 0 means auto-size (so boundingRect() gives the text width).
function mkLabel(parent as object, text as string, fontUri as string, size as integer, color as string, x as float, y as float, width = 0 as float, align = "left" as string) as object
    l = parent.CreateChild("Label")
    l.font = mkFont(fontUri, size)
    l.color = color
    l.translation = [x, y]
    if width > 0
        l.width = width
        l.horizAlign = align
    end if
    l.text = text
    return l
end function

function mkPoster(parent as object, uri as string, x as float, y as float, w as float, h as float) as object
    p = parent.CreateChild("Poster")
    p.uri = uri
    p.translation = [x, y]
    p.width = w
    p.height = h
    return p
end function

function mkRect(parent as object, color as string, x as float, y as float, w as float, h as float) as object
    r = parent.CreateChild("Rectangle")
    r.color = color
    r.translation = [x, y]
    r.width = w
    r.height = h
    return r
end function

function textWidth(l as object) as float
    return l.boundingRect().width
end function

sub clearChildren(node as object)
    n = node.GetChildCount()
    if n > 0 then node.RemoveChildrenIndex(n, 0)
end sub

function toStr(v as dynamic) as string
    if v = invalid then return ""
    t = type(v)
    if t = "roString" or t = "String" then return v
    if t = "roInteger" or t = "Integer" or t = "roInt" or t = "LongInteger" or t = "roLongInteger" then return v.ToStr()
    if t = "roFloat" or t = "Float" or t = "roDouble" or t = "Double" then return Str(v).Trim()
    if t = "roBoolean" or t = "Boolean"
        if v then return "true"
        return "false"
    end if
    return ""
end function

function num(v as dynamic, fallback as integer) as integer
    if v = invalid then return fallback
    t = type(v)
    if t = "roString" or t = "String" then return v.ToInt()
    return Int(v)
end function

function arr(v as dynamic) as object
    if v = invalid or type(v) <> "roArray" then return []
    return v
end function

function assoc(v as dynamic) as object
    if v = invalid or type(v) <> "roAssociativeArray" then return {}
    return v
end function

' "2026-12-05T00:31:00.000Z" → Unix seconds (UTC), or -1.
function isoToSec(iso as dynamic) as integer
    if iso = invalid then return -1
    s = toStr(iso)
    if Len(s) < 19 then return -1
    d = CreateObject("roDateTime")
    d.FromISO8601String(Left(s, 19))
    return d.AsSeconds()
end function

function deviceSec() as integer
    d = CreateObject("roDateTime")
    return d.AsSeconds()
end function

' "4:33 PM" → ["4:33", "PM"]
function splitTime(t as string) as object
    s = t.Trim()
    up = UCase(s)
    if Len(s) > 3 and (Right(up, 2) = "AM" or Right(up, 2) = "PM")
        return [Left(s, Len(s) - 2).Trim(), Right(s, 2)]
    end if
    return [s, ""]
end function

' Reverse a string character by character (for Roku OS builds that draw Hebrew left-to-right).
function reverseText(s as string) as string
    out = ""
    n = Len(s)
    for i = n to 1 step -1
        out = out + Mid(s, i, 1)
    end for
    return out
end function

function origin(url as string) as string
    p = Instr(1, url, "://")
    if p = 0 then return ""
    slash = Instr(p + 3, url, "/")
    if slash = 0 then return url
    return Left(url, slash - 1)
end function

function isTrue(v as dynamic) as boolean
    if v = invalid then return false
    t = type(v)
    if t = "roBoolean" or t = "Boolean" then return v
    return false
end function

' Split text into sentences, keeping closing punctuation/quotes and trailing spaces with each.
function splitSentences(text as string) as object
    out = []
    cur = ""
    n = Len(text)
    i = 1
    while i <= n
        ch = Mid(text, i, 1)
        cur = cur + ch
        if Instr(1, ".!?;", ch) > 0
            ' absorb more end punctuation, closing quotes/brackets, then whitespace
            while i < n and Instr(1, ".!?;", Mid(text, i + 1, 1)) > 0
                i = i + 1
                cur = cur + Mid(text, i, 1)
            end while
            while i < n and Instr(1, Chr(8221) + Chr(8217) + Chr(34) + "')", Mid(text, i + 1, 1)) > 0
                i = i + 1
                cur = cur + Mid(text, i, 1)
            end while
            while i < n and (Mid(text, i + 1, 1) = " " or Mid(text, i + 1, 1) = Chr(10))
                i = i + 1
                cur = cur + Mid(text, i, 1)
            end while
            out.Push(cur)
            cur = ""
        end if
        i = i + 1
    end while
    if cur <> "" then out.Push(cur)
    if out.Count() = 0 then out.Push(text)
    return out
end function
