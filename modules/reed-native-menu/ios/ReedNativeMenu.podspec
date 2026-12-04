Pod::Spec.new do |s|
  s.name = 'ReedNativeMenu'
  s.version = '1.0.0'
  s.summary = 'UIKit menus for Reed action buttons'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'Reed'
  s.homepage = 'https://reeddaily.com'
  s.platforms = { :ios => '15.1' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
