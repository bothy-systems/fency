// Exercise the public dispatcher used by Piet's ESP32 with the actual MQTT bytes.
// Source: https://github.com/OpenPiste/opp2-library (MIT), opp2_dispatcher.h.
#include <iostream>
#include <string>
#include <opp2.h>

int main() {
    OPP2::Dispatcher decoder;
    decoder.onFencers = [](const OPP2::Topic &, const OPP2::Fencers &f) {
        std::cout << f.right.fencer.id << '\n' << f.left.fencer.id << '\n';
    };
    decoder.onMatch = [](const OPP2::Topic &, const OPP2::Match &m) {
        const auto phase = m.phase_type == OPP2::PhaseType::POOL ? "pool" :
                           m.phase_type == OPP2::PhaseType::DE ? "DE" : "unknown";
        std::cout << m.competition << '\n' << phase << '\n' << m.match_num << '\n';
    };
    std::string topic, payload;
    while (std::getline(std::cin, topic) && std::getline(std::cin, payload)) {
        if (decoder.dispatch(topic.c_str(), payload.data(), payload.size()) != OPP2::DispatchResult::OK) {
            std::cerr << "Device rejected " << topic << '\n';
            return 1;
        }
    }
}
