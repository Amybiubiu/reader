import ExpoModulesCore
import Foundation

public final class ReedSessionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReedSession")

    Function("sessionCookie") { (address: String) -> String? in
      guard let url = URL(string: address) else { return nil }
      return HTTPCookieStorage.shared.cookies(for: url)?.first { $0.name == "bp-token" }?.value
    }

    Function("clearSessionCookie") { (address: String) in
      guard let url = URL(string: address) else { return }
      for cookie in HTTPCookieStorage.shared.cookies(for: url) ?? [] where cookie.name == "bp-token" {
        HTTPCookieStorage.shared.deleteCookie(cookie)
      }
    }

  }
}
