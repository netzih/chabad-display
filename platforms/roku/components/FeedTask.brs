sub init()
    m.top.functionName = "fetch"
end sub

sub fetch()
    xfer = CreateObject("roUrlTransfer")
    port = CreateObject("roMessagePort")
    xfer.SetMessagePort(port)
    url = m.top.url
    if Instr(1, url, "?") = 0 then url = url + "?t=" + CreateObject("roDateTime").AsSeconds().ToStr()
    xfer.SetUrl(url)
    xfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    xfer.InitClientCertificates()
    xfer.EnableEncodings(true)
    xfer.AddHeader("Accept", "application/json")
    if not xfer.AsyncGetToString()
        m.top.error = "request failed to start"
        return
    end if
    msg = Wait(20000, port)
    if type(msg) <> "roUrlEvent"
        xfer.AsyncCancel()
        m.top.error = "timeout"
        return
    end if
    code = msg.GetResponseCode()
    body = msg.GetString()
    if code <> 200 or body = invalid or Len(body) = 0
        m.top.error = "HTTP " + code.ToStr()
        return
    end if
    if ParseJson(body) = invalid
        m.top.error = "bad JSON"
        return
    end if
    ' The registry holds only 16 KB, so copies go to cachefs: (kept between launches), else tmp:.
    if m.top.cacheFile <> ""
        if not WriteAsciiFile("cachefs:/" + m.top.cacheFile, body)
            WriteAsciiFile("tmp:/" + m.top.cacheFile, body)
        end if
    end if
    m.top.result = body
end sub
